import "server-only";
import {
  EVALUATION_FREQUENCIES,
  fieldIndexesError,
  filterNameError,
  insightRuleError,
  LOG_CLASSES,
  logGroupNameError,
  logStreamNameError,
  metricFilterError,
  RETENTION_DAYS,
  savedQueryNameError,
  tagsError,
  transformerError,
  type InsightRuleForm,
  type LogClass,
  type MetricFilter,
  type TransformerStep,
} from "@/lib/logs";
import { HttpError } from "@/server/http";
import type { CreateLogGroupInput, DetectorInput, ExportInput, SubscriptionInput } from "@/server/services/logs";

const bad = (message: string, code = "InvalidParameterException") => new HttpError(400, code, message);
const check = (problem: string | null, code?: string) => {
  if (problem) throw bad(problem, code);
};
export const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown) => (typeof v === "string" ? v : "");
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export function logGroupParam(value: unknown): string {
  const name = str(value);
  check(logGroupNameError(name), "InvalidLogGroupName");
  return name;
}

export function logStreamParam(value: unknown): string {
  const name = str(value);
  check(logStreamNameError(name), "InvalidLogStreamName");
  return name;
}

export function retentionParam(value: unknown): number | undefined {
  if (value === undefined || value === null || value === 0) return undefined;
  if (typeof value !== "number" || !RETENTION_DAYS.includes(value)) throw bad("Choose one of the retention periods CloudWatch Logs supports.", "InvalidRetention");
  return value;
}

export function tagsParam(value: unknown) {
  const tags = (Array.isArray(value) ? value : []).map((x) => ({ key: str(obj(x).key), value: str(obj(x).value) }));
  check(tagsError(tags));
  return tags;
}

export function createLogGroupParam(value: unknown): CreateLogGroupInput {
  const v = obj(value);
  const logClass = (str(v.logClass) || "STANDARD") as LogClass;
  if (!LOG_CLASSES.some((c) => c.value === logClass)) throw bad("Choose Standard or Infrequent Access.");
  const kms = str(v.kmsKeyId).trim();
  if (kms && !/^arn:aws:kms:[a-z0-9-]+:\d{12}:key\/[\w-]+$/.test(kms)) throw bad("Enter a KMS key ARN, such as arn:aws:kms:us-east-1:000000000000:key/....");
  return { name: logGroupParam(v.name), retentionDays: retentionParam(v.retentionDays), logClass, kmsKeyId: kms || undefined, deletionProtection: v.deletionProtection === true, tags: tagsParam(v.tags) };
}

export function metricFilterParam(value: unknown): Omit<MetricFilter, "createdAt"> {
  const v = obj(value);
  const f = {
    name: str(v.name),
    pattern: str(v.pattern),
    namespace: str(v.namespace),
    metricName: str(v.metricName),
    metricValue: str(v.metricValue),
    defaultValue: typeof v.defaultValue === "number" && Number.isFinite(v.defaultValue) ? v.defaultValue : undefined,
    unit: str(v.unit) || undefined,
    dimensions: (Array.isArray(v.dimensions) ? v.dimensions : []).map((d) => ({ key: str(obj(d).key), value: str(obj(d).value) })),
  };
  check(metricFilterError(f));
  return f;
}

export function subscriptionParam(value: unknown): SubscriptionInput {
  const v = obj(value);
  const name = str(v.name);
  check(filterNameError(name, "Subscription filter name"));
  const destinationArn = str(v.destinationArn);
  if (!/^arn:aws:(lambda|kinesis|firehose):/.test(destinationArn)) throw bad("Choose a destination.");
  const roleArn = str(v.roleArn) || undefined;
  if (destinationArn.includes(":kinesis:") && !roleArn) throw bad("Choose the IAM role CloudWatch Logs uses to write to the stream.");
  const distribution = v.distribution === "Random" ? "Random" : v.distribution === "ByLogStream" ? "ByLogStream" : undefined;
  return { name, pattern: str(v.pattern).slice(0, 1024), destinationArn, roleArn, distribution };
}

export function exportParam(value: unknown): ExportInput {
  const v = obj(value);
  const from = Number(v.from);
  const to = Number(v.to);
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0) throw bad("Choose a valid time range.");
  if (from >= to) throw bad("The start of the range must come before the end.");
  const bucket = str(v.bucket);
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) throw bad("Enter an S3 bucket name.");
  const prefix = str(v.prefix).replace(/^\/+/, "");
  if (prefix.length > 512) throw bad("The S3 bucket prefix can be at most 512 characters long.");
  return { group: logGroupParam(v.group), from, to, streamPrefix: str(v.streamPrefix) || undefined, bucket, prefix: prefix || undefined };
}

export function fieldIndexesParam(value: unknown): string[] {
  const fields = strings(value).map((f) => f.trim());
  check(fieldIndexesError(fields));
  return fields;
}

export function transformerParam(value: unknown): Record<string, unknown>[] {
  const steps: TransformerStep[] = (Array.isArray(value) ? value : []).map((s) => ({ type: str(obj(s).type), params: str(obj(s).params) }));
  check(transformerError(steps));
  return steps.map((s) => ({ [s.type]: JSON.parse(s.params || "{}") }));
}

export function detectorParam(value: unknown): DetectorInput {
  const v = obj(value);
  const frequency = str(v.frequency) || "FIVE_MIN";
  if (!EVALUATION_FREQUENCIES.some((f) => f.value === frequency)) throw bad("Choose an evaluation frequency.");
  const visibilityDays = Number(v.visibilityDays ?? 21);
  if (!Number.isInteger(visibilityDays) || visibilityDays < 7 || visibilityDays > 90) throw bad("Anomaly visibility time must be from 7 to 90 days.");
  const name = str(v.name);
  if (name.length > 128) throw bad("Detector names can be at most 128 characters long.");
  return { name: name || undefined, frequency, pattern: str(v.pattern) || undefined, visibilityDays };
}

export function insightRuleParam(value: unknown): InsightRuleForm {
  const v = obj(value);
  const operators = ["In", "NotIn", "StartsWith", "GreaterThan", "LessThan", "IsPresent"] as const;
  const f: InsightRuleForm = {
    name: str(v.name),
    format: v.format === "CLF" ? "CLF" : "JSON",
    keys: strings(v.keys),
    aggregateOn: v.aggregateOn === "Sum" ? "Sum" : "Count",
    valueOf: str(v.valueOf),
    filters: (Array.isArray(v.filters) ? v.filters : []).map((x) => {
      const o = obj(x);
      const operator = operators.find((op) => op === o.operator) ?? "In";
      return { match: str(o.match), operator, value: str(o.value) };
    }),
  };
  check(insightRuleError(f));
  return f;
}

export function savedQueryParam(value: unknown) {
  const v = obj(value);
  const name = str(v.name).trim();
  check(savedQueryNameError(name));
  const query = str(v.query);
  if (!query.trim() || query.length > 10000) throw bad("Enter a query of up to 10,000 characters.");
  return { id: str(v.id) || undefined, name, query, groups: strings(v.groups).map(logGroupParam) };
}

/** A time in epoch milliseconds from a query string value, or undefined. */
export function timeParam(value: string | null): number | undefined {
  if (!value) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw bad("Times must be epoch milliseconds.");
  return n;
}
