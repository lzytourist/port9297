import "server-only";
import { defaultQueueForm, queueFormError, queueNameError, sendError, type AttributeType, type QueueForm, type SendInput } from "@/lib/sqs";
import { HttpError } from "@/server/http";

const bad = (message: string, code = "InvalidParameterValue") => new HttpError(400, code, message);
export const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown) => (typeof v === "string" ? v : "");
const bool = (v: unknown) => v === true;
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);
const duration = (v: unknown, fallback: QueueForm["visibility"]): QueueForm["visibility"] => {
  const d = obj(v);
  return { value: str(d.value) || fallback.value, unit: oneOf(d.unit, ["seconds", "minutes", "hours", "days"] as const, fallback.unit) };
};

export function queueNameParam(value: unknown): string {
  const name = str(value);
  const problem = queueNameError(name, name.endsWith(".fifo") ? "fifo" : "standard");
  if (problem) throw bad(problem);
  return name;
}

/** The create/edit queue form, checked with the same rules the page uses. */
export function queueFormParam(value: unknown, creating: boolean): QueueForm {
  const v = obj(value);
  const d = defaultQueueForm();
  const who = (w: unknown) => {
    const x = obj(w);
    return { who: oneOf(x.who, ["owner", "specified"] as const, "owner"), principals: str(x.principals) };
  };
  const ra = obj(v.redriveAllow);
  const dlq = obj(v.dlq);
  const f: QueueForm = {
    type: oneOf(v.type, ["standard", "fifo"] as const, "standard"),
    name: str(v.name),
    visibility: duration(v.visibility, d.visibility),
    retention: duration(v.retention, d.retention),
    delay: duration(v.delay, d.delay),
    maxSize: str(v.maxSize) || d.maxSize,
    waitTime: str(v.waitTime) || d.waitTime,
    contentBasedDeduplication: bool(v.contentBasedDeduplication),
    highThroughput: bool(v.highThroughput),
    deduplicationScope: oneOf(v.deduplicationScope, ["queue", "messageGroup"] as const, "queue"),
    throughputLimit: oneOf(v.throughputLimit, ["perQueue", "perMessageGroupId"] as const, "perQueue"),
    sse: oneOf(v.sse, ["disabled", "sqs", "kms"] as const, "sqs"),
    kmsKey: str(v.kmsKey),
    dataKeyReuse: duration(v.dataKeyReuse, d.dataKeyReuse),
    policyMode: oneOf(v.policyMode, ["basic", "advanced"] as const, "basic"),
    send: who(v.send),
    receive: who(v.receive),
    policyJson: str(v.policyJson),
    redriveAllow: {
      enabled: bool(ra.enabled),
      permission: oneOf(ra.permission, ["allowAll", "byQueue", "denyAll"] as const, "allowAll"),
      queues: Array.isArray(ra.queues) ? ra.queues.map(str) : [],
    },
    dlq: { enabled: bool(dlq.enabled), arn: str(dlq.arn), maxReceives: str(dlq.maxReceives) || "10" },
    tags: Array.isArray(v.tags) ? v.tags.map((t) => ({ key: str(obj(t).key), value: str(obj(t).value) })) : [],
  };
  const problem = queueFormError(f, creating);
  if (problem) throw bad(problem);
  return f;
}

export function sendParam(value: unknown, queue: Parameters<typeof sendError>[1]): SendInput {
  const v = obj(value);
  const delay = v.delaySeconds === undefined || v.delaySeconds === "" ? undefined : Number(v.delaySeconds);
  const m: SendInput = {
    body: str(v.body),
    delaySeconds: delay !== undefined && Number.isFinite(delay) ? delay : undefined,
    groupId: str(v.groupId) || undefined,
    deduplicationId: str(v.deduplicationId) || undefined,
    attributes: Array.isArray(v.attributes)
      ? v.attributes.map((a) => ({ name: str(obj(a).name), type: oneOf<AttributeType>(obj(a).type, ["String", "Number", "Binary"], "String"), value: str(obj(a).value) }))
      : [],
  };
  const problem = sendError(m, queue);
  if (problem) throw bad(problem);
  return m;
}

export function arnParam(value: unknown, service: "sqs" | "sns" | "lambda", what: string): string {
  const arn = str(value);
  if (!new RegExp(`^arn:aws:${service}:[a-z0-9-]+:\\d{12}:.+`).test(arn)) throw bad(`Choose ${what}.`);
  return arn;
}
