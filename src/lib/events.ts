// Amazon EventBridge: event buses, rules and their targets, archives, replays and sending events.
// Shared by the pages and the API routes.

export const ACCOUNT = "000000000000";
export const DEFAULT_BUS = "default";

export interface BusSummary {
  name: string;
  arn: string;
  description: string;
  createdAt?: string;
  modifiedAt?: string;
}

export interface BusDetails extends BusSummary {
  policy: string;
  tags: Tag[];
}

export interface Tag {
  key: string;
  value: string;
}

export interface RuleSummary {
  name: string;
  arn: string;
  bus: string;
  description: string;
  state: "ENABLED" | "DISABLED" | string;
  eventPattern?: string;
  scheduleExpression?: string;
  managedBy?: string;
}

export interface TargetDetails {
  id: string;
  arn: string;
  roleArn?: string;
  input?: string;
  inputPath?: string;
  inputTransformer?: { pathsMap: Record<string, string>; template: string };
  retry?: { maximumAgeSeconds?: number; maximumAttempts?: number };
  deadLetterArn?: string;
  messageGroupId?: string;
}

export interface RuleDetails extends RuleSummary {
  createdBy?: string;
  targets: TargetDetails[];
  tags: Tag[];
}

export interface ArchiveSummary {
  name: string;
  arn?: string;
  sourceArn: string;
  description: string;
  state: string;
  stateReason?: string;
  retentionDays: number;
  eventCount: number;
  sizeBytes: number;
  eventPattern?: string;
  createdAt?: string;
}

export interface ReplaySummary {
  name: string;
  arn?: string;
  archiveArn: string;
  description: string;
  state: string;
  stateReason?: string;
  destination?: string;
  ruleArns: string[];
  eventStart?: string;
  eventEnd?: string;
  lastReplayed?: string;
  replayStart?: string;
  replayEnd?: string;
}

export const ruleTypeLabel = (r: Pick<RuleSummary, "managedBy" | "scheduleExpression">) => (r.managedBy ? "Managed rule" : r.scheduleExpression ? "Scheduled Standard" : "Standard");

export const busArn = (name: string, region: string) => `arn:aws:events:${region}:${ACCOUNT}:event-bus/${name}`;
export const archiveArn = (name: string, region: string) => `arn:aws:events:${region}:${ACCOUNT}:archive/${name}`;
export const ruleArn = (bus: string, name: string, region: string) => `arn:aws:events:${region}:${ACCOUNT}:rule/${bus === DEFAULT_BUS ? "" : `${bus}/`}${name}`;
export const busOfArn = (arn: string) => arn.split(":event-bus/")[1] ?? arn;
export const nameOfArn = (arn: string) => arn.split(/[:/]/).pop() ?? arn;

export const busHref = (name: string) => `/events/bus?name=${encodeURIComponent(name)}`;
export const ruleHref = (bus: string, name: string) => `/events/rule?bus=${encodeURIComponent(bus)}&name=${encodeURIComponent(name)}`;
export const archiveHref = (name: string) => `/events/archive?name=${encodeURIComponent(name)}`;
export const replayHref = (name: string) => `/events/replay?name=${encodeURIComponent(name)}`;

// ---------- Names and JSON ----------

export function busNameError(name: string): string | null {
  if (!name) return "Enter a name.";
  if (name.length > 256) return "A name can have up to 256 characters.";
  if (!/^[A-Za-z0-9/._-]+$/.test(name)) return "Use only letters, numbers and these characters: / . - _";
  if (name === DEFAULT_BUS) return "The name default is taken by your account's default event bus.";
  if (name.startsWith("aws.")) return "A name can't start with aws.";
  return null;
}

export function ruleNameError(name: string): string | null {
  if (!name) return "Enter a name.";
  if (name.length > 64) return "A name can have up to 64 characters.";
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return "Use only letters, numbers and these characters: . - _";
  return null;
}

export function archiveNameError(name: string): string | null {
  if (!name) return "Enter a name.";
  if (name.length > 48) return "A name can have up to 48 characters.";
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return "Use only letters, numbers and these characters: . - _";
  return null;
}

export function replayNameError(name: string): string | null {
  if (!name) return "Enter a name.";
  if (name.length > 64) return "A name can have up to 64 characters.";
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return "Use only letters, numbers and these characters: . - _";
  return null;
}

/** The JSON object in `text`, or the reason it isn't one. */
export function parseObject(text: string): { value?: Record<string, unknown>; error?: string } {
  try {
    const v = JSON.parse(text);
    if (!v || typeof v !== "object" || Array.isArray(v)) return { error: "Enter a JSON object, in braces { }." };
    return { value: v };
  } catch (e) {
    return { error: `This isn't valid JSON: ${(e as Error).message}` };
  }
}

export function eventPatternError(text: string): string | null {
  if (!text.trim()) return "Enter an event pattern.";
  const { value, error } = parseObject(text);
  if (error) return error;
  if (!Object.keys(value!).length) return "An event pattern must name at least one field.";
  return null;
}

export const pretty = (json?: string) => {
  if (!json) return "";
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
};

// ---------- Event pattern form ----------

export interface PatternForm {
  method: "form" | "json";
  /** Pattern form: the sources and detail types to match, comma-separated. */
  sources: string;
  detailTypes: string;
  json: string;
}

const list = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

export function patternFromForm(p: PatternForm): string {
  if (p.method === "json") return p.json;
  const out: Record<string, string[]> = {};
  if (list(p.sources).length) out.source = list(p.sources);
  if (list(p.detailTypes).length) out["detail-type"] = list(p.detailTypes);
  return JSON.stringify(out, null, 2);
}

/** Opens a pattern in the form if it only matches source and detail-type values; otherwise in the JSON editor. */
export function patternFormFrom(pattern: string): PatternForm {
  const { value } = parseObject(pattern);
  const strings = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === "string");
  if (value && Object.keys(value).every((k) => (k === "source" || k === "detail-type") && strings(value[k]))) {
    return { method: "form", sources: ((value.source as string[]) ?? []).join(", "), detailTypes: ((value["detail-type"] as string[]) ?? []).join(", "), json: pretty(pattern) };
  }
  return { method: "json", sources: "", detailTypes: "", json: pretty(pattern) };
}

export function patternFormError(p: PatternForm): string | null {
  if (p.method === "form" && !list(p.sources).length && !list(p.detailTypes).length) return "Enter an event source or a detail type to match.";
  return eventPatternError(patternFromForm(p));
}

export const SAMPLE_EVENT = JSON.stringify(
  {
    version: "0",
    id: "6a7e8feb-b491-4cf7-a9f1-bf3703467718",
    "detail-type": "OrderPlaced",
    source: "com.example.shop",
    account: ACCOUNT,
    time: "2026-01-01T12:00:00Z",
    region: "us-east-1",
    resources: [],
    detail: { orderId: "1234", amount: 25 },
  },
  null,
  2,
);

// ---------- Schedules ----------

export type RateUnit = "minutes" | "hours" | "days";

export interface ScheduleForm {
  mode: "rate" | "cron";
  value: string;
  unit: RateUnit;
  cron: string;
}

export const defaultSchedule = (): ScheduleForm => ({ mode: "rate", value: "5", unit: "minutes", cron: "0 12 * * ? *" });

/** rate(1 minute), rate(5 minutes): the unit is singular only for 1. */
export function scheduleExpression(s: ScheduleForm): string {
  if (s.mode === "cron") return `cron(${s.cron.trim()})`;
  const n = Number(s.value);
  return `rate(${n} ${n === 1 ? s.unit.slice(0, -1) : s.unit})`;
}

export function scheduleFormFrom(expression: string): ScheduleForm {
  const rate = expression.match(/^rate\((\d+) (minute|hour|day)s?\)$/);
  if (rate) return { ...defaultSchedule(), mode: "rate", value: rate[1], unit: `${rate[2]}s` as RateUnit };
  const cron = expression.match(/^cron\((.*)\)$/);
  return { ...defaultSchedule(), mode: "cron", cron: cron ? cron[1] : expression };
}

export function scheduleError(s: ScheduleForm): string | null {
  if (s.mode === "rate") {
    if (!/^\d+$/.test(s.value) || Number(s.value) < 1) return "Enter a whole number of 1 or more.";
    return null;
  }
  const fields = s.cron.trim().split(/\s+/);
  if (fields.length !== 6) return "A cron expression has six fields: minutes, hours, day of month, month, day of week and year.";
  if (fields[2] !== "?" && fields[4] !== "?") return "Use ? in either the day-of-month or the day-of-week field.";
  return null;
}

export function scheduleLabel(expression?: string): string {
  if (!expression) return "-";
  const rate = expression.match(/^rate\((\d+) (minute|hour|day)s?\)$/);
  if (rate) return `Every ${rate[1] === "1" ? "" : `${rate[1]} `}${rate[2]}${rate[1] === "1" ? "" : "s"}`;
  return expression;
}

// ---------- Targets ----------

export type TargetKind = "bus" | "service";
export type TargetService = "lambda" | "sqs" | "sns" | "sfn";

export const TARGET_SERVICES: { value: TargetService; label: string }[] = [
  { value: "lambda", label: "Lambda function" },
  { value: "sqs", label: "SQS queue" },
  { value: "sns", label: "SNS topic" },
  { value: "sfn", label: "Step Functions state machine" },
];

export type InputMode = "matched" | "path" | "constant" | "transformer";

export interface TargetForm {
  /** Kept when editing a rule, so the target keeps its ID. */
  id: string;
  kind: TargetKind;
  service: TargetService;
  arn: string;
  messageGroupId: string;
  role: { mode: "create" | "existing"; arn: string };
  input: { mode: InputMode; path: string; constant: string; pathsMap: string; template: string };
  retry: { hours: string; minutes: string; attempts: string };
  dlq: { enabled: boolean; arn: string };
}

export const defaultTarget = (): TargetForm => ({
  id: "",
  kind: "service",
  service: "lambda",
  arn: "",
  messageGroupId: "",
  role: { mode: "create", arn: "" },
  input: { mode: "matched", path: "$.detail", constant: '{\n  "key": "value"\n}', pathsMap: '{\n  "source": "$.source"\n}', template: '"An event came from <source>."' },
  retry: { hours: "24", minutes: "0", attempts: "185" },
  dlq: { enabled: false, arn: "" },
});

export function serviceOfArn(arn: string): TargetService | "bus" | null {
  if (arn.startsWith("arn:aws:lambda:")) return "lambda";
  if (arn.startsWith("arn:aws:sqs:")) return "sqs";
  if (arn.startsWith("arn:aws:sns:")) return "sns";
  if (arn.startsWith("arn:aws:states:")) return "sfn";
  if (arn.includes(":event-bus/")) return "bus";
  return null;
}

export const targetTypeLabel = (arn: string) => {
  const s = serviceOfArn(arn);
  return s === "bus" ? "EventBridge event bus" : (TARGET_SERVICES.find((x) => x.value === s)?.label ?? "Other");
};

/** Event bus and Step Functions targets need a role that EventBridge assumes. */
export const needsRole = (t: Pick<TargetForm, "kind" | "service">) => t.kind === "bus" || t.service === "sfn";
const isFifo = (arn: string) => arn.startsWith("arn:aws:sqs:") && arn.endsWith(".fifo");
export const needsGroupId = (t: Pick<TargetForm, "kind" | "arn">) => t.kind === "service" && isFifo(t.arn);

export function targetError(t: TargetForm, index: number): string | null {
  const n = `Target ${index + 1}`;
  if (!t.arn) return `${n}: choose ${t.kind === "bus" ? "an event bus" : `a ${TARGET_SERVICES.find((s) => s.value === t.service)!.label.toLowerCase()}`}.`;
  if (needsGroupId(t) && !t.messageGroupId.trim()) return `${n}: a FIFO queue needs a message group ID.`;
  if (needsRole(t) && t.role.mode === "existing" && !t.role.arn) return `${n}: choose a role.`;
  if (t.kind === "service") {
    if (t.input.mode === "path" && !t.input.path.startsWith("$")) return `${n}: a JSON path starts with $, such as $.detail.`;
    if (t.input.mode === "constant") {
      try {
        JSON.parse(t.input.constant);
      } catch {
        return `${n}: the constant must be valid JSON.`;
      }
    }
    if (t.input.mode === "transformer") {
      const { value, error } = parseObject(t.input.pathsMap);
      if (error) return `${n}: input path: ${error}`;
      if (Object.keys(value!).length > 100) return `${n}: the input path can have up to 100 variables.`;
      if (Object.values(value!).some((v) => typeof v !== "string" || !v.startsWith("$"))) return `${n}: each input path value is a JSON path, such as $.detail.id.`;
      if (!t.input.template.trim()) return `${n}: enter a template.`;
    }
    const h = Number(t.retry.hours);
    const m = Number(t.retry.minutes);
    if (!/^\d+$/.test(t.retry.hours) || !/^\d+$/.test(t.retry.minutes) || m > 59) return `${n}: enter the maximum age of an event in hours and minutes.`;
    const seconds = h * 3600 + m * 60;
    if (seconds < 60 || seconds > 86400) return `${n}: the maximum age of an event is between 1 minute and 24 hours.`;
    if (!/^\d+$/.test(t.retry.attempts) || Number(t.retry.attempts) > 185) return `${n}: retry attempts are between 0 and 185.`;
    if (t.dlq.enabled && !t.dlq.arn) return `${n}: choose a dead-letter queue.`;
    if (t.dlq.enabled && isFifo(t.dlq.arn)) return `${n}: a dead-letter queue must be a standard queue.`;
  }
  return null;
}

export function targetFormFrom(d: TargetDetails): TargetForm {
  const t = defaultTarget();
  const service = serviceOfArn(d.arn);
  const age = d.retry?.maximumAgeSeconds ?? 86400;
  return {
    ...t,
    id: d.id,
    kind: service === "bus" ? "bus" : "service",
    service: service && service !== "bus" ? service : "lambda",
    arn: d.arn,
    messageGroupId: d.messageGroupId ?? "",
    role: d.roleArn ? { mode: "existing", arn: d.roleArn } : t.role,
    input: d.inputTransformer
      ? { ...t.input, mode: "transformer", pathsMap: JSON.stringify(d.inputTransformer.pathsMap, null, 2), template: d.inputTransformer.template }
      : d.inputPath
        ? { ...t.input, mode: "path", path: d.inputPath }
        : d.input !== undefined
          ? { ...t.input, mode: "constant", constant: pretty(d.input) }
          : t.input,
    retry: { hours: String(Math.floor(age / 3600)), minutes: String(Math.floor((age % 3600) / 60)), attempts: String(d.retry?.maximumAttempts ?? 185) },
    dlq: d.deadLetterArn ? { enabled: true, arn: d.deadLetterArn } : t.dlq,
  };
}

// ---------- The rule form ----------

export interface RuleForm {
  bus: string;
  name: string;
  description: string;
  enabled: boolean;
  type: "pattern" | "schedule";
  pattern: PatternForm;
  schedule: ScheduleForm;
  targets: TargetForm[];
  tags: Tag[];
}

export const MAX_TARGETS = 5;

export const defaultRuleForm = (bus = DEFAULT_BUS): RuleForm => ({
  bus,
  name: "",
  description: "",
  enabled: true,
  type: "pattern",
  pattern: { method: "form", sources: "", detailTypes: "", json: '{\n  "source": ["com.example.shop"]\n}' },
  schedule: defaultSchedule(),
  targets: [defaultTarget()],
  tags: [],
});

export function tagsError(tags: Tag[]): string | null {
  if (tags.length > 50) return "You can add up to 50 tags.";
  if (tags.some((t) => !t.key.trim())) return "Enter a key for each tag.";
  if (tags.some((t) => t.key.length > 128 || t.value.length > 256)) return "A tag key can have up to 128 characters, and a value up to 256.";
  if (tags.some((t) => t.key.toLowerCase().startsWith("aws:"))) return "A tag key can't start with aws:.";
  if (new Set(tags.map((t) => t.key)).size !== tags.length) return "Each tag key can be used only once.";
  return null;
}

/** The step of the create rule wizard that has a problem, for the wizard's Next button. */
export function ruleStepError(f: RuleForm, step: number, creating: boolean): string | null {
  if (step === 0) {
    if (creating) {
      const n = ruleNameError(f.name);
      if (n) return n;
    }
    if (f.description.length > 512) return "A description can have up to 512 characters.";
    if (f.type === "schedule" && f.bus !== DEFAULT_BUS) return "A schedule rule can run only on the default event bus.";
    return null;
  }
  if (step === 1) return f.type === "pattern" ? patternFormError(f.pattern) : scheduleError(f.schedule);
  if (step === 2) {
    if (!f.targets.length) return "Add at least one target.";
    if (f.targets.length > MAX_TARGETS) return `A rule can have up to ${MAX_TARGETS} targets.`;
    for (const [i, t] of f.targets.entries()) {
      const e = targetError(t, i);
      if (e) return e;
    }
    return null;
  }
  if (step === 3) return tagsError(f.tags);
  return null;
}

export function ruleFormError(f: RuleForm, creating: boolean): string | null {
  for (const step of [0, 1, 2, 3]) {
    const e = ruleStepError(f, step, creating);
    if (e) return e;
  }
  return null;
}

export function ruleFormFrom(r: RuleDetails): RuleForm {
  return {
    ...defaultRuleForm(r.bus),
    name: r.name,
    description: r.description,
    enabled: r.state !== "DISABLED",
    type: r.scheduleExpression ? "schedule" : "pattern",
    pattern: r.eventPattern ? patternFormFrom(r.eventPattern) : defaultRuleForm().pattern,
    schedule: r.scheduleExpression ? scheduleFormFrom(r.scheduleExpression) : defaultSchedule(),
    targets: r.targets.map(targetFormFrom),
    tags: r.tags,
  };
}

// ---------- Event buses ----------

export interface BusForm {
  name: string;
  description: string;
  policy: string;
  tags: Tag[];
}

export const policyTemplate = (bus: string, region: string) =>
  JSON.stringify(
    {
      Version: "2012-10-17",
      Statement: [
        {
          Sid: "AllowAccountToPutEvents",
          Effect: "Allow",
          Principal: { AWS: "arn:aws:iam::111122223333:root" },
          Action: "events:PutEvents",
          Resource: busArn(bus || "bus-name", region),
        },
      ],
    },
    null,
    2,
  );

export function busPolicyError(text: string): string | null {
  if (!text.trim()) return null;
  const { value, error } = parseObject(text);
  if (error) return error;
  if (!Array.isArray(value!.Statement) || !value!.Statement.length) return "A policy needs a Statement list.";
  return null;
}

export function busFormError(f: BusForm, creating: boolean): string | null {
  if (creating) {
    const n = busNameError(f.name);
    if (n) return n;
  }
  if (f.description.length > 512) return "A description can have up to 512 characters.";
  return busPolicyError(f.policy) ?? tagsError(f.tags);
}

// ---------- Sending events ----------

export interface EventEntry {
  bus: string;
  source: string;
  detailType: string;
  detail: string;
  resources: string;
}

export const defaultEntry = (bus = DEFAULT_BUS): EventEntry => ({ bus, source: "", detailType: "", detail: '{\n  "key1": "value1"\n}', resources: "" });
export const MAX_ENTRIES = 10;

export function entryError(e: EventEntry, index: number): string | null {
  const n = `Event ${index + 1}`;
  if (!e.source.trim()) return `${n}: enter an event source.`;
  if (e.source.trim().startsWith("aws.")) return `${n}: event sources that start with aws. are reserved for AWS services.`;
  if (!e.detailType.trim()) return `${n}: enter a detail type.`;
  const { error } = parseObject(e.detail);
  if (error) return `${n}: event detail: ${error}`;
  if (new TextEncoder().encode(JSON.stringify(e)).length > 256 * 1024) return `${n}: an event can be up to 256 KB.`;
  return null;
}

export const resourcesOf = (e: EventEntry) =>
  e.resources
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean);

// ---------- Archives and replays ----------

export interface ArchiveForm {
  name: string;
  description: string;
  source: string;
  retention: "indefinite" | "days";
  days: string;
  filter: boolean;
  pattern: string;
}

export const defaultArchiveForm = (source = ""): ArchiveForm => ({
  name: "",
  description: "",
  source,
  retention: "indefinite",
  days: "30",
  filter: false,
  pattern: '{\n  "source": ["com.example.shop"]\n}',
});

export function archiveFormError(f: ArchiveForm, creating: boolean): string | null {
  if (creating) {
    const n = archiveNameError(f.name);
    if (n) return n;
    if (!f.source) return "Choose the event bus to archive.";
  }
  if (f.description.length > 512) return "A description can have up to 512 characters.";
  if (f.retention === "days" && (!/^\d+$/.test(f.days) || Number(f.days) < 1)) return "Enter the number of days to keep events, 1 or more.";
  if (f.filter) return eventPatternError(f.pattern);
  return null;
}

export const retentionLabel = (days: number) => (days ? `${days} days` : "Indefinite");

export interface ReplayForm {
  name: string;
  description: string;
  archive: string;
  allRules: boolean;
  rules: string[];
  start: { date: string; time: string };
  end: { date: string; time: string };
}

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const hm = (d: Date) => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;

/** A replay of the last hour, in UTC. */
export const defaultReplayForm = (now: Date, archive = ""): ReplayForm => {
  const start = new Date(now.getTime() - 3600_000);
  const end = new Date(now.getTime() + 60_000);
  return { name: "", description: "", archive, allRules: true, rules: [], start: { date: ymd(start), time: hm(start) }, end: { date: ymd(end), time: hm(end) } };
};

export const utc = (p: { date: string; time: string }) => new Date(`${p.date}T${p.time || "00:00"}:00Z`);

export function replayFormError(f: ReplayForm, now: Date): string | null {
  const n = replayNameError(f.name);
  if (n) return n;
  if (f.description.length > 512) return "A description can have up to 512 characters.";
  if (!f.archive) return "Choose the archive to replay.";
  if (!f.allRules && !f.rules.length) return "Choose at least one rule, or choose All rules.";
  if (f.rules.length > 100) return "You can choose up to 100 rules.";
  const s = utc(f.start);
  const e = utc(f.end);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return "Enter a start and end date and time.";
  if (s >= e) return "The end time must be after the start time.";
  if (s > now) return "The start time must be in the past.";
  return null;
}
