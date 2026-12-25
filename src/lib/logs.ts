/** CloudWatch Logs helpers shared by pages and routes. */

// ---------- Log groups ----------

/** Retention values CloudWatch Logs accepts, in days. */
export const RETENTION_DAYS = [
  1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288, 3653,
];

export function retentionLabel(days?: number): string {
  if (!days) return "Never expire";
  if (days % 365 === 0 || days === 731 || days === 1096 || days === 1827) {
    const years = Math.round(days / 365);
    return `${years} year${years === 1 ? "" : "s"}`;
  }
  if (days >= 30 && days % 30 === 0) return `${days / 30} month${days === 30 ? "" : "s"}`;
  return `${days} day${days === 1 ? "" : "s"}`;
}

export type LogClass = "STANDARD" | "INFREQUENT_ACCESS";
export const LOG_CLASSES: { value: LogClass; label: string; description: string }[] = [
  { value: "STANDARD", label: "Standard", description: "All CloudWatch Logs features, for logs you monitor and analyze often." },
  { value: "INFREQUENT_ACCESS", label: "Infrequent Access", description: "Lower ingestion cost, with fewer features (no metric filters, Live Tail or subscription filters)." },
];
export const logClassLabel = (c?: string) => LOG_CLASSES.find((x) => x.value === c)?.label ?? "Standard";

export function logGroupNameError(name: string): string | null {
  if (!name) return "Enter a log group name.";
  if (name.length > 512) return "Log group names can be at most 512 characters long.";
  if (!/^[.\-_/#A-Za-z0-9]+$/.test(name)) return "Use only letters, numbers and . - _ / #";
  return null;
}

export function logStreamNameError(name: string): string | null {
  if (!name) return "Enter a log stream name.";
  if (name.length > 512) return "Log stream names can be at most 512 characters long.";
  if (/[:*]/.test(name)) return "Log stream names can't contain : or *.";
  return null;
}

/** A tag list as the editors keep it: keys 1-128, values 0-256, at most 50. */
export function tagsError(tags: { key: string; value: string }[]): string | null {
  if (tags.length > 50) return "A log group can have at most 50 tags.";
  const seen = new Set<string>();
  for (const t of tags) {
    if (!t.key) return "Enter a key for each tag.";
    if (t.key.length > 128) return "Tag keys can be at most 128 characters long.";
    if (t.value.length > 256) return "Tag values can be at most 256 characters long.";
    if (t.key.toLowerCase().startsWith("aws:")) return "Tag keys can't start with aws:.";
    if (seen.has(t.key)) return `The tag key "${t.key}" is used more than once.`;
    seen.add(t.key);
  }
  return null;
}

export interface LogGroupSummary {
  name: string;
  arn: string;
  logClass: LogClass;
  retentionDays?: number;
  storedBytes?: number;
  createdAt?: string;
  metricFilterCount: number;
  kmsKeyId?: string;
  dataProtection?: string;
  deletionProtection: boolean;
}

export interface LogStreamSummary {
  name: string;
  firstEventAt?: string;
  lastEventAt?: string;
  createdAt?: string;
}

export interface LogEvent {
  timestamp: string;
  message: string;
  stream?: string;
  id?: string;
  ingestedAt?: string;
}

export const groupHref = (name: string) => `/logs/groups/details?name=${encodeURIComponent(name)}`;
export const groupPageHref = (page: string, name: string, extra: Record<string, string> = {}) =>
  `/logs/groups/${page}?${new URLSearchParams({ name, ...extra })}`;
export const streamHref = (group: string, stream: string) =>
  `/logs/groups/stream?group=${encodeURIComponent(group)}&stream=${encodeURIComponent(stream)}`;
export const insightsHref = (groups: string[]) => `/logs/insights?${new URLSearchParams(groups.map((g) => ["group", g]))}`;
export const tailHref = (groups: string[]) => `/logs/live-tail?${new URLSearchParams(groups.map((g) => ["group", g]))}`;

/** The ARN form most Logs APIs take as a log group identifier (no trailing :*). */
export const groupArn = (region: string, name: string, account = "000000000000") => `arn:aws:logs:${region}:${account}:log-group:${name}`;

// ---------- Time ranges ----------

export const RELATIVE_RANGES = [
  { value: "5m", label: "5m", ms: 5 * 60_000 },
  { value: "15m", label: "15m", ms: 15 * 60_000 },
  { value: "30m", label: "30m", ms: 30 * 60_000 },
  { value: "1h", label: "1h", ms: 3_600_000 },
  { value: "3h", label: "3h", ms: 3 * 3_600_000 },
  { value: "12h", label: "12h", ms: 12 * 3_600_000 },
  { value: "1d", label: "1d", ms: 86_400_000 },
  { value: "1w", label: "1w", ms: 7 * 86_400_000 },
] as const;

/** Kept for older callers: the stream and search pages' quick ranges. */
export const TIME_RANGES = [
  { value: "5m", label: "Last 5 minutes", ms: 5 * 60_000 },
  { value: "1h", label: "Last hour", ms: 3_600_000 },
  { value: "1d", label: "Last day", ms: 86_400_000 },
  { value: "1w", label: "Last week", ms: 7 * 86_400_000 },
  { value: "all", label: "All time", ms: 0 },
] as const;

// ---------- Metric filters ----------

export interface MetricFilter {
  name: string;
  pattern: string;
  namespace: string;
  metricName: string;
  metricValue: string;
  defaultValue?: number;
  unit?: string;
  dimensions: { key: string; value: string }[];
  createdAt?: string;
}

export const METRIC_UNITS = [
  "None", "Seconds", "Microseconds", "Milliseconds", "Bytes", "Kilobytes", "Megabytes", "Gigabytes", "Terabytes",
  "Bits", "Kilobits", "Megabits", "Gigabits", "Terabits", "Percent", "Count", "Bytes/Second", "Kilobytes/Second",
  "Megabytes/Second", "Gigabytes/Second", "Terabytes/Second", "Bits/Second", "Kilobits/Second", "Megabits/Second",
  "Gigabits/Second", "Terabits/Second", "Count/Second",
];

/** Filter names and subscription filter names: 1-512 characters, no : or *. */
export function filterNameError(name: string, what = "Filter name"): string | null {
  if (!name) return `Enter a ${what.toLowerCase()}.`;
  if (name.length > 512) return `${what}s can be at most 512 characters long.`;
  if (/[:*]/.test(name)) return `${what}s can't contain : or *.`;
  return null;
}

const METRIC_PART = /^[^:*$]{1,255}$/;

export function metricFilterError(f: Omit<MetricFilter, "createdAt">): string | null {
  if (f.pattern.length > 1024) return "Filter patterns can be at most 1024 characters long.";
  const name = filterNameError(f.name);
  if (name) return name;
  if (!METRIC_PART.test(f.namespace)) return "Enter a metric namespace of 1 to 255 characters, without : * or $.";
  if (!METRIC_PART.test(f.metricName)) return "Enter a metric name of 1 to 255 characters, without : * or $.";
  if (!f.metricValue) return "Enter a metric value: a number, or a field such as $.latency.";
  if (!/^-?\d+(\.\d+)?$/.test(f.metricValue) && !/^\$[\w.[\]]+$/.test(f.metricValue)) return "The metric value must be a number or a field such as $.latency or $size.";
  if (f.dimensions.length > 3) return "A metric filter can have at most three dimensions.";
  if (f.dimensions.length && f.defaultValue !== undefined) return "Metric filters with dimensions can't have a default value.";
  for (const d of f.dimensions) {
    if (!d.key || !d.value) return "Enter a name and a field for each dimension.";
    if (!/^\$/.test(d.value)) return `The dimension ${d.key} must take its value from a field, such as $.${d.key}.`;
  }
  return null;
}

// ---------- Subscription filters ----------

export type DestinationType = "lambda" | "kinesis";

export interface SubscriptionFilter {
  name: string;
  pattern: string;
  destinationArn: string;
  roleArn?: string;
  distribution?: string;
  createdAt?: string;
}

export const destinationType = (arn: string) => (arn.includes(":lambda:") ? "Lambda" : arn.includes(":kinesis:") ? "Kinesis" : arn.includes(":firehose:") ? "Firehose" : "Other");

/** A log group can have at most two subscription filters. */
export const MAX_SUBSCRIPTION_FILTERS = 2;

// ---------- Export tasks ----------

export interface ExportTask {
  id: string;
  name?: string;
  group: string;
  from?: string;
  to?: string;
  bucket: string;
  prefix?: string;
  status: string;
  message?: string;
  createdAt?: string;
  completedAt?: string;
}

/** The bucket policy an export needs, as the console shows it. */
export function exportBucketPolicy(bucket: string, region: string, account = "000000000000"): string {
  return JSON.stringify(
    {
      Version: "2012-10-17",
      Statement: [
        { Effect: "Allow", Principal: { Service: `logs.${region}.amazonaws.com` }, Action: "s3:GetBucketAcl", Resource: `arn:aws:s3:::${bucket}`, Condition: { StringEquals: { "aws:SourceAccount": [account] } } },
        { Effect: "Allow", Principal: { Service: `logs.${region}.amazonaws.com` }, Action: "s3:PutObject", Resource: `arn:aws:s3:::${bucket}/*`, Condition: { StringEquals: { "s3:x-amz-acl": "bucket-owner-full-control", "aws:SourceAccount": [account] } } },
      ],
    },
    null,
    2,
  );
}

// ---------- Data protection ----------

/** Common managed data identifiers (the full list in AWS is longer). */
export const MANAGED_DATA_IDENTIFIERS = [
  "Address", "AwsSecretKey", "BankAccountNumber-US", "CreditCardExpiration", "CreditCardNumber", "CreditCardSecurityCode",
  "DriversLicense-US", "EmailAddress", "IpAddress", "LatLong", "Name", "OpenSshPrivateKey", "PgpPrivateKey",
  "PhoneNumber-US", "PkcsPrivateKey", "PuttyPrivateKey", "Ssn-US", "VehicleIdentificationNumber",
];
const IDENTIFIER_PREFIX = "arn:aws:dataprotection::aws:data-identifier/";

export interface CustomIdentifier {
  name: string;
  regex: string;
}

export interface DataProtectionForm {
  identifiers: string[];
  custom: CustomIdentifier[];
  auditLogGroup: string;
  auditBucket: string;
}

export function dataProtectionError(f: DataProtectionForm): string | null {
  if (!f.identifiers.length && !f.custom.length) return "Choose at least one data identifier.";
  if (f.custom.length > 10) return "A policy can have at most 10 custom data identifiers.";
  const names = new Set<string>();
  for (const c of f.custom) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(c.name)) return "Custom identifier names use letters, numbers, _ and -, up to 128 characters.";
    if (names.has(c.name)) return `The custom identifier ${c.name} is used more than once.`;
    names.add(c.name);
    if (!c.regex || c.regex.length > 200) return `Enter a regular expression of up to 200 characters for ${c.name}.`;
    try {
      new RegExp(c.regex);
    } catch {
      return `The regular expression for ${c.name} isn't valid.`;
    }
  }
  return null;
}

/** The policy document: an Audit statement and a Deidentify (mask) statement over the same identifiers. */
export function buildDataProtectionPolicy(f: DataProtectionForm): string {
  const ids = [...f.identifiers.map((i) => IDENTIFIER_PREFIX + i), ...f.custom.map((c) => c.name)];
  const destination: Record<string, unknown> = {};
  if (f.auditLogGroup) destination.CloudWatchLogs = { LogGroup: f.auditLogGroup };
  if (f.auditBucket) destination.S3 = { Bucket: f.auditBucket };
  return JSON.stringify({
    Name: "data-protection-policy",
    Description: "",
    Version: "2021-06-01",
    ...(f.custom.length ? { Configuration: { CustomDataIdentifier: f.custom.map((c) => ({ Name: c.name, Regex: c.regex })) } } : {}),
    Statement: [
      { Sid: "audit-policy", DataIdentifier: ids, Operation: { Audit: { FindingsDestination: destination } } },
      { Sid: "redact-policy", DataIdentifier: ids, Operation: { Deidentify: { MaskConfig: {} } } },
    ],
  });
}

/** Reads a policy document back into the form (unknown shapes give an empty form). */
export function parseDataProtectionPolicy(doc: string | undefined): DataProtectionForm {
  const empty: DataProtectionForm = { identifiers: [], custom: [], auditLogGroup: "", auditBucket: "" };
  if (!doc) return empty;
  try {
    const p = JSON.parse(doc);
    const custom: CustomIdentifier[] = (p.Configuration?.CustomDataIdentifier ?? []).map((c: { Name: string; Regex: string }) => ({ name: c.Name, regex: c.Regex }));
    const ids: string[] = p.Statement?.[0]?.DataIdentifier ?? [];
    const dest = p.Statement?.find((s: { Operation?: { Audit?: unknown } }) => s.Operation?.Audit)?.Operation.Audit.FindingsDestination ?? {};
    return {
      identifiers: ids.filter((i) => i.startsWith(IDENTIFIER_PREFIX)).map((i) => i.slice(IDENTIFIER_PREFIX.length)),
      custom,
      auditLogGroup: dest.CloudWatchLogs?.LogGroup ?? "",
      auditBucket: dest.S3?.Bucket ?? "",
    };
  } catch {
    return empty;
  }
}

// ---------- Field indexes, transformers, anomaly detection ----------

export function fieldIndexesError(fields: string[]): string | null {
  if (fields.length > 20) return "A log group can index at most 20 fields.";
  const seen = new Set<string>();
  for (const f of fields) {
    if (!f.trim()) return "Enter a field path for each index, or remove the empty row.";
    if (f.length > 100) return "Field paths can be at most 100 characters long.";
    if (seen.has(f)) return `The field ${f} is listed more than once.`;
    seen.add(f);
  }
  return null;
}

/** Transformer parsers (one must come first) and processors, with each one's starting parameters. */
export const PARSERS: { value: string; label: string; params: Record<string, unknown> }[] = [
  { value: "parseJSON", label: "parseJSON", params: {} },
  { value: "parseKeyValue", label: "parseKeyValue", params: { fieldDelimiter: "&", keyValueDelimiter: "=" } },
  { value: "csv", label: "csv", params: { delimiter: ",", quoteCharacter: '"', columns: ["column1", "column2"] } },
  { value: "grok", label: "grok", params: { match: "%{COMMONAPACHELOG}" } },
  { value: "parseCloudfront", label: "parseCloudfront", params: {} },
  { value: "parseVPC", label: "parseVPC", params: {} },
  { value: "parseWAF", label: "parseWAF", params: {} },
  { value: "parseRoute53", label: "parseRoute53", params: {} },
  { value: "parsePostgres", label: "parsePostgres", params: {} },
];

export const PROCESSORS: { value: string; label: string; params: Record<string, unknown> }[] = [
  { value: "addKeys", label: "addKeys", params: { entries: [{ key: "env", value: "dev" }] } },
  { value: "copyValue", label: "copyValue", params: { entries: [{ source: "a", target: "b" }] } },
  { value: "deleteKeys", label: "deleteKeys", params: { withKeys: ["password"] } },
  { value: "moveKeys", label: "moveKeys", params: { entries: [{ source: "a", target: "b" }] } },
  { value: "renameKeys", label: "renameKeys", params: { entries: [{ key: "a", renameTo: "b" }] } },
  { value: "lowerCaseString", label: "lowerCaseString", params: { withKeys: ["level"] } },
  { value: "upperCaseString", label: "upperCaseString", params: { withKeys: ["level"] } },
  { value: "trimString", label: "trimString", params: { withKeys: ["message"] } },
  { value: "splitString", label: "splitString", params: { entries: [{ source: "path", delimiter: "/" }] } },
  { value: "substituteString", label: "substituteString", params: { entries: [{ source: "message", from: "secret", to: "***" }] } },
  { value: "typeConverter", label: "typeConverter", params: { entries: [{ key: "status", type: "integer" }] } },
  { value: "dateTimeConverter", label: "dateTimeConverter", params: { source: "time", target: "isoTime", matchPatterns: ["yyyy-MM-dd'T'HH:mm:ss"] } },
  { value: "listToMap", label: "listToMap", params: { source: "items", key: "name" } },
];

export interface TransformerStep {
  type: string;
  params: string;
}

export function transformerError(steps: TransformerStep[]): string | null {
  if (!steps.length) return "Choose a parser.";
  if (!PARSERS.some((p) => p.value === steps[0].type)) return "The first processor must be a parser.";
  if (steps.length > 20) return "A transformer can have at most 20 processors.";
  if (steps.filter((s) => s.type === "grok").length > 1) return "A transformer can have only one grok processor.";
  const preconfigured = ["parseCloudfront", "parseVPC", "parseWAF", "parseRoute53", "parsePostgres"];
  if (steps.slice(1).some((s) => preconfigured.includes(s.type))) return "A pre-configured parser can only be the first processor.";
  for (const [i, s] of steps.entries()) {
    try {
      const p = JSON.parse(s.params || "{}");
      if (!p || typeof p !== "object" || Array.isArray(p)) return `Processor ${i + 1} (${s.type}): parameters must be a JSON object.`;
    } catch {
      return `Processor ${i + 1} (${s.type}): the parameters aren't valid JSON.`;
    }
  }
  return null;
}

export const toTransformerConfig = (steps: TransformerStep[]) => steps.map((s) => ({ [s.type]: JSON.parse(s.params || "{}") }));
export const fromTransformerConfig = (config: Record<string, unknown>[]): TransformerStep[] =>
  config.map((c) => {
    const [type, params] = Object.entries(c)[0] ?? ["parseJSON", {}];
    return { type, params: JSON.stringify(params ?? {}, null, 2) };
  });

export const EVALUATION_FREQUENCIES = [
  { value: "FIVE_MIN", label: "5 minutes" },
  { value: "TEN_MIN", label: "10 minutes" },
  { value: "FIFTEEN_MIN", label: "15 minutes" },
  { value: "THIRTY_MIN", label: "30 minutes" },
  { value: "ONE_HOUR", label: "1 hour" },
];

export interface AnomalyDetector {
  arn: string;
  name?: string;
  frequency?: string;
  pattern?: string;
  status?: string;
  visibilityDays?: number;
  createdAt?: string;
}

export interface Anomaly {
  id: string;
  description?: string;
  pattern?: string;
  priority?: string;
  state?: string;
  firstSeen?: string;
  lastSeen?: string;
  active?: boolean;
}

// ---------- Contributor Insights ----------

export interface InsightRuleForm {
  name: string;
  format: "JSON" | "CLF";
  keys: string[];
  aggregateOn: "Count" | "Sum";
  valueOf: string;
  filters: { match: string; operator: "In" | "NotIn" | "StartsWith" | "GreaterThan" | "LessThan" | "IsPresent"; value: string }[];
}

export interface InsightRule {
  name: string;
  state: string;
  definition: string;
  groups: string[];
}

export function insightRuleError(f: InsightRuleForm): string | null {
  if (!/^[\x20-\x7E]{1,128}$/.test(f.name) || /[:*$]/.test(f.name)) return "Enter a rule name of 1 to 128 characters, without : * or $.";
  if (!f.keys.length || f.keys.length > 4) return "Choose 1 to 4 contribution keys.";
  if (f.keys.some((k) => !k.trim())) return "Enter each contribution key, or remove the empty one.";
  if (f.aggregateOn === "Sum" && !f.valueOf.trim()) return "Enter the field to sum.";
  if (f.filters.some((x) => !x.match.trim() || (x.operator !== "IsPresent" && !x.value.trim()))) return "Complete each filter, or remove it.";
  return null;
}

/** The rule definition CloudWatch expects for a log-group rule. */
export function buildInsightRule(f: InsightRuleForm, groups: string[]): string {
  const value = (op: string, v: string) => (op === "IsPresent" ? v !== "false" : op === "GreaterThan" || op === "LessThan" ? Number(v) : v.split(",").map((x) => x.trim()));
  return JSON.stringify({
    Schema: { Name: "CloudWatchLogRule", Version: 1 },
    LogGroupNames: groups,
    LogFormat: f.format,
    ...(f.format === "CLF" ? { Fields: { 1: "ip", 4: "timestamp", 5: "request", 6: "statusCode", 7: "size" } } : {}),
    Contribution: {
      Keys: f.keys,
      ...(f.aggregateOn === "Sum" ? { ValueOf: f.valueOf } : {}),
      Filters: f.filters.map((x) => ({ Match: x.match, [x.operator]: value(x.operator, x.value) })),
    },
    AggregateOn: f.aggregateOn,
  });
}

// ---------- Logs Insights ----------

export interface SavedQuery {
  id: string;
  name: string;
  query: string;
  groups: string[];
  modifiedAt?: string;
}

export interface QueryHistoryEntry {
  id: string;
  query: string;
  status?: string;
  createdAt?: string;
  group?: string;
}

export const DEFAULT_QUERY = "fields @timestamp, @message, @logStream, @log\n| sort @timestamp desc\n| limit 10000";

/** Saved query names: folders are written as "folder/name". */
export function savedQueryNameError(name: string): string | null {
  if (!name.trim()) return "Enter a name for the query.";
  if (name.length > 255) return "Query names can be at most 255 characters long.";
  if (name.startsWith("/") || name.endsWith("/") || name.includes("//")) return "Folder names can't be empty.";
  return null;
}

/** Whether a query aggregates (so its results can be shown as a chart). */
export const isStatsQuery = (q: string) => /\|\s*stats\s/i.test(q) || /^\s*stats\s/i.test(q);

/** Query results as CSV, in the column order the results table shows. */
export function rowsToCsv(rows: Record<string, string>[]): string {
  const columns: string[] = [];
  for (const r of rows) for (const k of Object.keys(r)) if (!columns.includes(k)) columns.push(k);
  const cell = (v: string | undefined) => {
    const s = v ?? "";
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.map(cell).join(","), ...rows.map((r) => columns.map((c) => cell(r[c])).join(","))].join("\n") + "\n";
}

/** Bytes as the console shows stored bytes. */
export function bytesLabel(bytes: number | undefined): string {
  if (bytes === undefined) return "-";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes;
  let i = -1;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(1)} ${units[i]}`;
}
