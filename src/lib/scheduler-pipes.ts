/**
 * Shared types, expression builders, ARN cross-linker, state indicators, and form validators
 * for Amazon EventBridge Scheduler and EventBridge Pipes. Pure functions: safe in browser & server.
 */

export interface TagPair {
  key: string;
  value: string;
}

export type FlexibleWindowMode = "OFF" | "FLEXIBLE";
export type ActionAfterCompletion = "NONE" | "DELETE";

export interface ScheduleGroupItem {
  name: string;
  arn: string;
  state: string;
  createdAt?: string;
  lastModifiedAt?: string;
  tags: TagPair[];
}

export interface ScheduleItem {
  name: string;
  arn: string;
  groupName: string;
  description?: string;
  state: string;
  scheduleExpression: string;
  scheduleExpressionTimezone: string;
  flexibleWindowMode: FlexibleWindowMode;
  flexibleWindowMinutes?: number;
  actionAfterCompletion: ActionAfterCompletion;
  startDate?: string;
  endDate?: string;
  targetArn: string;
  targetRoleArn: string;
  targetInput?: string;
  deadLetterArn?: string;
  maximumRetryAttempts?: number;
  maximumEventAgeSeconds?: number;
  sqsMessageGroupId?: string;
  createdAt?: string;
  lastModifiedAt?: string;
}

export interface PipeItem {
  name: string;
  arn: string;
  description?: string;
  desiredState: string;
  currentState: string;
  stateReason?: string;
  sourceArn: string;
  enrichmentArn?: string;
  targetArn: string;
  roleArn: string;
  batchSize?: number;
  startingPosition?: string;
  filterPatterns: string[];
  targetInputTemplate?: string;
  createdAt?: string;
  lastModifiedAt?: string;
  tags: TagPair[];
}

export interface ConnectableResourceGroup {
  queues: { name: string; arn: string }[];
  topics: { name: string; arn: string }[];
  functions: { name: string; arn: string }[];
  stateMachines: { name: string; arn: string }[];
  eventBuses: { name: string; arn: string }[];
  kinesisStreams: { name: string; arn: string }[];
  dynamoStreams: { name: string; arn: string }[];
  firehoseStreams: { name: string; arn: string }[];
  roles: { name: string; arn: string }[];
}

export const COMMON_TIMEZONES = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Dhaka",
  "Asia/Tokyo",
  "Asia/Singapore",
] as const;

export const STARTER_PIPE_FILTERS: { id: string; label: string; pattern: string }[] = [
  {
    id: "all-sqs",
    label: "Match SQS events",
    pattern: JSON.stringify({ eventSource: ["aws:sqs"] }, null, 2),
  },
  {
    id: "sqs-body-prefix",
    label: "Match SQS JSON body prefix",
    pattern: JSON.stringify({ body: [{ prefix: '{"keep":true' }] }, null, 2),
  },
  {
    id: "all-kinesis",
    label: "Match Kinesis events",
    pattern: JSON.stringify({ eventSource: ["aws:kinesis"] }, null, 2),
  },
];

/** Formats a Date as the exact `YYYY-MM-DDTHH:MM:SS` UTC timestamp EventBridge Scheduler `at()` requires. */
export function formatAtTimestamp(date: Date): string {
  return date.toISOString().slice(0, 19);
}

export function buildScheduleExpression(input: {
  kind: "at" | "rate" | "cron";
  atIso?: string;
  rateValue?: string;
  rateUnit?: "minutes" | "hours" | "days";
  cronExpr?: string;
}): string {
  if (input.kind === "at") {
    const clean = (input.atIso ?? "").trim().replace(/Z$/i, "").slice(0, 19);
    return `at(${clean})`;
  }
  if (input.kind === "rate") {
    const n = Math.max(1, Math.floor(Number(input.rateValue) || 1));
    const unit = input.rateUnit ?? "minutes";
    const word = n === 1 ? unit.replace(/s$/, "") : unit;
    return `rate(${n} ${word})`;
  }
  const cron = (input.cronExpr ?? "").trim();
  return cron.startsWith("cron(") ? cron : `cron(${cron})`;
}

export function parseScheduleExpressionKind(expr: string): "One-time" | "Rate-based" | "Cron-based" | "Custom" {
  const s = (expr || "").trim().toLowerCase();
  if (s.startsWith("at(")) return "One-time";
  if (s.startsWith("rate(")) return "Rate-based";
  if (s.startsWith("cron(")) return "Cron-based";
  return "Custom";
}

export function serviceLabelForArn(arn?: string): string {
  if (!arn) return "-";
  if (arn.includes(":sqs:")) return "SQS";
  if (arn.includes(":sns:")) return "SNS";
  if (arn.includes(":lambda:")) return "Lambda";
  if (arn.includes(":states:")) return "Step Functions";
  if (arn.includes(":events:")) return "EventBridge";
  if (arn.includes(":kinesis:")) return "Kinesis";
  if (arn.includes(":firehose:")) return "Firehose";
  if (arn.includes(":dynamodb:")) return "DynamoDB";
  return "AWS";
}

export function shortNameForArn(arn?: string): string {
  if (!arn) return "-";
  if (arn.includes(":table/") && arn.includes("/stream/")) {
    const tbl = arn.split(":table/")[1]?.split("/")[0];
    return tbl ? `${tbl} (stream)` : arn;
  }
  const slashIdx = arn.lastIndexOf("/");
  const colonIdx = arn.lastIndexOf(":");
  const idx = Math.max(slashIdx, colonIdx);
  return idx >= 0 ? arn.slice(idx + 1) : arn;
}

export function consoleHrefForTargetArn(arn?: string): string | null {
  if (!arn) return null;
  const enc = encodeURIComponent;
  if (arn.includes(":sqs:")) {
    const name = arn.slice(arn.lastIndexOf(":") + 1);
    return name ? `/sqs/queues/${enc(name)}` : null;
  }
  if (arn.includes(":sns:")) {
    const name = arn.slice(arn.lastIndexOf(":") + 1);
    return name ? `/sns/topics/${enc(name)}` : null;
  }
  if (arn.includes(":lambda:") && arn.includes(":function:")) {
    const fn = arn.split(":function:")[1]?.split(":")[0];
    return fn ? `/lambda/functions/${enc(fn)}` : null;
  }
  if (arn.includes(":states:") && arn.includes(":stateMachine:")) {
    return `/stepfunctions/state-machine?arn=${enc(arn)}`;
  }
  if (arn.includes(":events:") && arn.includes(":event-bus/")) {
    const bus = arn.split(":event-bus/")[1];
    return bus ? `/events/bus?name=${enc(bus)}` : null;
  }
  if (arn.includes(":kinesis:") && arn.includes(":stream/")) {
    const stream = arn.split(":stream/")[1];
    return stream ? `/kinesis/streams/stream?name=${enc(stream)}` : null;
  }
  if (arn.includes(":firehose:") && arn.includes(":deliverystream/")) {
    const stream = arn.split(":deliverystream/")[1];
    return stream ? `/firehose/stream?name=${enc(stream)}` : null;
  }
  if (arn.includes(":dynamodb:") && arn.includes(":table/")) {
    const table = arn.split(":table/")[1]?.split("/")[0];
    return table ? `/dynamodb/tables/${enc(table)}` : null;
  }
  return null;
}

export function schedulerStateIndicator(state: string): {
  type: "success" | "stopped" | "in-progress" | "error" | "pending";
  label: string;
} {
  const s = (state || "").toUpperCase();
  if (s === "ENABLED" || s === "ACTIVE") return { type: "success", label: s === "ACTIVE" ? "Active" : "Enabled" };
  if (s === "DISABLED") return { type: "stopped", label: "Disabled" };
  if (s === "DELETING") return { type: "in-progress", label: "Deleting" };
  return { type: "pending", label: state || "Unknown" };
}

export function isPipeTransitioning(state: string): boolean {
  const s = (state || "").toUpperCase();
  return s === "CREATING" || s === "UPDATING" || s === "STARTING" || s === "STOPPING" || s === "DELETING";
}

export function pipeStateIndicator(state: string): {
  type: "success" | "stopped" | "in-progress" | "error" | "pending";
  label: string;
} {
  const s = (state || "").toUpperCase();
  if (s === "RUNNING") return { type: "success", label: "Running" };
  if (s === "STOPPED") return { type: "stopped", label: "Stopped" };
  if (isPipeTransitioning(s)) return { type: "in-progress", label: s.charAt(0) + s.slice(1).toLowerCase() };
  if (s.includes("FAIL")) return { type: "error", label: s };
  return { type: "pending", label: state || "Unknown" };
}

const NAME_RE = /^[a-zA-Z0-9._-]{1,64}$/;

export function scheduleGroupFormError(name: string): string | null {
  const clean = name.trim();
  if (!clean) return "Enter a schedule group name.";
  if (!NAME_RE.test(clean)) {
    return "Schedule group name must be 1–64 characters using letters, numbers, dots, hyphens, or underscores.";
  }
  return null;
}

export function scheduleFormError(input: {
  name: string;
  scheduleExpression: string;
  targetArn: string;
  flexibleWindowMode: FlexibleWindowMode;
  flexibleWindowMinutes?: number;
  targetInput?: string;
}): string | null {
  const name = input.name.trim();
  if (!name) return "Enter a schedule name.";
  if (!NAME_RE.test(name)) {
    return "Schedule name must be 1–64 characters using letters, numbers, dots, hyphens, or underscores.";
  }
  const expr = input.scheduleExpression.trim();
  if (!expr) return "Enter a schedule expression (at(...), rate(...), or cron(...)).";
  if (!/^(at|rate|cron)\(.+\)$/i.test(expr)) {
    return "Schedule expression must start with at(...), rate(...), or cron(...).";
  }
  if (!input.targetArn.trim()) return "Choose a target resource.";
  if (input.flexibleWindowMode === "FLEXIBLE") {
    const mins = input.flexibleWindowMinutes ?? 0;
    if (!Number.isFinite(mins) || mins < 1 || mins > 1440) {
      return "Flexible time window must be between 1 and 1440 minutes.";
    }
  }
  if (input.targetInput?.trim()) {
    try {
      JSON.parse(input.targetInput);
    } catch {
      return "Target payload must be valid JSON (or leave it blank).";
    }
  }
  return null;
}

export function pipeFormError(input: {
  name: string;
  sourceArn: string;
  targetArn: string;
  filterPatterns?: string[];
}): string | null {
  const name = input.name.trim();
  if (!name) return "Enter a pipe name.";
  if (!NAME_RE.test(name)) {
    return "Pipe name must be 1–64 characters using letters, numbers, dots, hyphens, or underscores.";
  }
  if (!input.sourceArn.trim()) return "Choose a source (SQS queue, Kinesis stream, or DynamoDB stream).";
  if (!input.targetArn.trim()) return "Choose a target resource.";
  for (const pat of input.filterPatterns ?? []) {
    if (!pat.trim()) continue;
    try {
      const parsed = JSON.parse(pat);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return "Each filter pattern must be a JSON object.";
      }
    } catch {
      return "Every filter pattern must be valid JSON.";
    }
  }
  return null;
}
