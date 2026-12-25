import "server-only";
import {
  defaultDelivery,
  defaultTopicForm,
  LOGGING_PROTOCOLS,
  PROTOCOLS,
  publishError,
  subscriptionFormError,
  topicFormError,
  topicNameError,
  topicTypeOf,
  BACKOFF_FUNCTIONS,
  type LoggingProtocol,
  type Protocol,
  type PublishAttributeType,
  type PublishInput,
  type SubscriptionForm,
  type TopicForm,
} from "@/lib/sns";
import { HttpError } from "@/server/http";
import { obj } from "@/server/routes/sqs";

export { obj };
const bad = (message: string) => new HttpError(400, "InvalidParameter", message);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const bool = (v: unknown) => v === true;
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);

export function topicNameParam(value: unknown): string {
  const name = str(value);
  const problem = topicNameError(name, topicTypeOf(name));
  if (problem) throw bad(problem);
  return name;
}

/** The create/edit topic form, checked with the same rules the page uses. */
export function topicFormParam(value: unknown, creating: boolean): TopicForm {
  const v = obj(value);
  const d = defaultTopicForm();
  const p = obj(v.publish);
  const s = obj(v.subscribe);
  const del = obj(v.delivery);
  const dd = defaultDelivery();
  const log = obj(v.logging);
  const arch = obj(v.archive);
  const ids = LOGGING_PROTOCOLS.map((x) => x.id);
  const f: TopicForm = {
    type: oneOf(v.type, ["standard", "fifo"] as const, "standard"),
    name: str(v.name),
    displayName: str(v.displayName),
    contentBasedDeduplication: bool(v.contentBasedDeduplication),
    throughputScope: oneOf(v.throughputScope, ["Topic", "MessageGroup"] as const, "Topic"),
    encryption: bool(v.encryption),
    kmsKey: str(v.kmsKey) || d.kmsKey,
    policyMode: oneOf(v.policyMode, ["basic", "advanced"] as const, "basic"),
    publish: { who: oneOf(p.who, ["owner", "everyone", "specified"] as const, "owner"), principals: str(p.principals) },
    subscribe: { who: oneOf(s.who, ["owner", "everyone", "specified", "endpoints"] as const, "owner"), principals: str(s.principals), endpoints: str(s.endpoints) },
    policyJson: str(v.policyJson),
    delivery: {
      retries: str(del.retries) || dd.retries,
      noDelayRetries: str(del.noDelayRetries) || dd.noDelayRetries,
      minDelay: str(del.minDelay) || dd.minDelay,
      minDelayRetries: str(del.minDelayRetries) || dd.minDelayRetries,
      maxDelay: str(del.maxDelay) || dd.maxDelay,
      maxDelayRetries: str(del.maxDelayRetries) || dd.maxDelayRetries,
      maxReceiveRate: str(del.maxReceiveRate),
      backoff: oneOf(del.backoff, BACKOFF_FUNCTIONS, "linear"),
      overrideSubscriptions: bool(del.overrideSubscriptions),
      contentType: str(del.contentType) || dd.contentType,
    },
    logging: {
      protocols: Array.isArray(log.protocols) ? log.protocols.filter((x): x is LoggingProtocol => ids.includes(x as LoggingProtocol)) : [],
      sampleRate: str(log.sampleRate),
      successRole: str(log.successRole),
      failureRole: str(log.failureRole),
    },
    tracing: bool(v.tracing),
    archive: { enabled: bool(arch.enabled), days: str(arch.days) || "30" },
    tags: Array.isArray(v.tags) ? v.tags.map((x) => ({ key: str(obj(x).key), value: str(obj(x).value) })) : [],
  };
  const problem = topicFormError(f, creating);
  if (problem) throw bad(problem);
  return f;
}

export function subscriptionFormParam(value: unknown, creating: boolean): SubscriptionForm {
  const v = obj(value);
  const filter = obj(v.filter);
  const dlq = obj(v.dlq);
  const f: SubscriptionForm = {
    topicArn: str(v.topicArn),
    protocol: oneOf<Protocol>(v.protocol, PROTOCOLS.map((x) => x.value), "sqs"),
    endpoint: str(v.endpoint).trim(),
    firehoseRole: str(v.firehoseRole),
    rawDelivery: bool(v.rawDelivery),
    filter: { enabled: bool(filter.enabled), scope: oneOf(filter.scope, ["MessageAttributes", "MessageBody"] as const, "MessageAttributes"), json: str(filter.json) },
    dlq: { enabled: bool(dlq.enabled), arn: str(dlq.arn) },
  };
  const problem = subscriptionFormError(f, creating);
  if (problem) throw bad(problem);
  return f;
}

export function subscriptionArnParam(value: unknown): string {
  const arn = str(value);
  if (!/^arn:aws:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_.-]+:[0-9a-f-]+$/.test(arn)) throw bad("Choose a subscription.");
  return arn;
}

export function publishParam(value: unknown, topic: Parameters<typeof publishError>[1]): PublishInput {
  const v = obj(value);
  const m: PublishInput = {
    subject: str(v.subject),
    groupId: str(v.groupId),
    deduplicationId: str(v.deduplicationId),
    bodyMode: oneOf(v.bodyMode, ["identical", "custom"] as const, "identical"),
    body: str(v.body),
    attributes: Array.isArray(v.attributes)
      ? v.attributes.map((a) => ({ name: str(obj(a).name), type: oneOf<PublishAttributeType>(obj(a).type, ["String", "String.Array", "Number", "Binary"], "String"), value: str(obj(a).value) }))
      : [],
  };
  const problem = publishError(m, topic);
  if (problem) throw bad(problem);
  return m;
}
