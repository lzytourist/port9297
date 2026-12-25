import "server-only";
import {
  archiveFormError,
  busFormError,
  defaultArchiveForm,
  defaultReplayForm,
  defaultRuleForm,
  defaultTarget,
  entryError,
  MAX_ENTRIES,
  replayFormError,
  ruleFormError,
  tagsError,
  TARGET_SERVICES,
  type ArchiveForm,
  type BusForm,
  type EventEntry,
  type InputMode,
  type RateUnit,
  type ReplayForm,
  type RuleForm,
  type Tag,
  type TargetForm,
} from "@/lib/events";
import { HttpError } from "@/server/http";
import { obj } from "@/server/routes/sqs";

export { obj };
const bad = (message: string) => new HttpError(400, "ValidationException", message);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const bool = (v: unknown) => v === true;
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);
const arr = (v: unknown) => (Array.isArray(v) ? v : []);

/** A required query parameter. */
export function queryParam(request: Request, key: string, label = key): string {
  const v = new URL(request.url).searchParams.get(key) ?? "";
  if (!v || v.length > 512) throw bad(`Choose ${label}.`);
  return v;
}

export function tagsParam(v: unknown): Tag[] {
  const tags = arr(v).map((x) => ({ key: str(obj(x).key), value: str(obj(x).value) }));
  const e = tagsError(tags);
  if (e) throw bad(e);
  return tags;
}

function targetParam(v: unknown): TargetForm {
  const x = obj(v);
  const d = defaultTarget();
  const input = obj(x.input);
  const retry = obj(x.retry);
  const role = obj(x.role);
  const dlq = obj(x.dlq);
  return {
    id: str(x.id).slice(0, 64),
    kind: oneOf(x.kind, ["bus", "service"] as const, "service"),
    service: oneOf(x.service, TARGET_SERVICES.map((s) => s.value), "lambda"),
    arn: str(x.arn),
    messageGroupId: str(x.messageGroupId),
    role: { mode: oneOf(role.mode, ["create", "existing"] as const, "create"), arn: str(role.arn) },
    input: {
      mode: oneOf<InputMode>(input.mode, ["matched", "path", "constant", "transformer"], "matched"),
      path: str(input.path) || d.input.path,
      constant: str(input.constant),
      pathsMap: str(input.pathsMap),
      template: str(input.template),
    },
    retry: { hours: str(retry.hours) || d.retry.hours, minutes: str(retry.minutes) || "0", attempts: str(retry.attempts) || d.retry.attempts },
    dlq: { enabled: bool(dlq.enabled), arn: str(dlq.arn) },
  };
}

export function ruleParam(v: unknown, creating: boolean): RuleForm {
  const x = obj(v);
  const d = defaultRuleForm();
  const p = obj(x.pattern);
  const s = obj(x.schedule);
  const f: RuleForm = {
    bus: str(x.bus) || d.bus,
    name: str(x.name),
    description: str(x.description),
    enabled: x.enabled !== false,
    type: oneOf(x.type, ["pattern", "schedule"] as const, "pattern"),
    pattern: { method: oneOf(p.method, ["form", "json"] as const, "form"), sources: str(p.sources), detailTypes: str(p.detailTypes), json: str(p.json) },
    schedule: { mode: oneOf(s.mode, ["rate", "cron"] as const, "rate"), value: str(s.value), unit: oneOf<RateUnit>(s.unit, ["minutes", "hours", "days"], "minutes"), cron: str(s.cron) },
    targets: arr(x.targets).map(targetParam),
    tags: arr(x.tags).map((t) => ({ key: str(obj(t).key), value: str(obj(t).value) })),
  };
  const e = ruleFormError(f, creating);
  if (e) throw bad(e);
  return f;
}

export function busParam(v: unknown, creating: boolean): BusForm {
  const x = obj(v);
  const f: BusForm = { name: str(x.name), description: str(x.description), policy: str(x.policy), tags: arr(x.tags).map((t) => ({ key: str(obj(t).key), value: str(obj(t).value) })) };
  const e = busFormError(f, creating);
  if (e) throw bad(e);
  return f;
}

export function entriesParam(v: unknown): EventEntry[] {
  const entries = arr(v).map((e) => {
    const x = obj(e);
    return { bus: str(x.bus) || "default", source: str(x.source), detailType: str(x.detailType), detail: str(x.detail), resources: str(x.resources) };
  });
  if (!entries.length || entries.length > MAX_ENTRIES) throw bad(`Send between 1 and ${MAX_ENTRIES} events.`);
  for (const [i, e] of entries.entries()) {
    const problem = entryError(e, i);
    if (problem) throw bad(problem);
  }
  return entries;
}

export function archiveParam(v: unknown, creating: boolean): ArchiveForm {
  const x = obj(v);
  const d = defaultArchiveForm();
  const f: ArchiveForm = {
    name: str(x.name),
    description: str(x.description),
    source: str(x.source),
    retention: oneOf(x.retention, ["indefinite", "days"] as const, "indefinite"),
    days: str(x.days) || d.days,
    filter: bool(x.filter),
    pattern: str(x.pattern),
  };
  const e = archiveFormError(f, creating);
  if (e) throw bad(e);
  return f;
}

export function replayParam(v: unknown): ReplayForm {
  const x = obj(v);
  const d = defaultReplayForm(new Date());
  const s = obj(x.start);
  const e = obj(x.end);
  const f: ReplayForm = {
    name: str(x.name),
    description: str(x.description),
    archive: str(x.archive),
    allRules: x.allRules !== false,
    rules: arr(x.rules).map(str).filter(Boolean),
    start: { date: str(s.date) || d.start.date, time: str(s.time) || d.start.time },
    end: { date: str(e.date) || d.end.date, time: str(e.time) || d.end.time },
  };
  const problem = replayFormError(f, new Date());
  if (problem) throw bad(problem);
  return f;
}
