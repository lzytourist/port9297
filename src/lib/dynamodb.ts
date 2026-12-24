/**
 * DynamoDB helpers shared by pages and routes. Items are kept in DynamoDB JSON
 * ({"S": "text"}, {"N": "42"}, …), the same format the CLI uses, so nothing is lost.
 */

export type AttributeValue =
  | { S: string }
  | { N: string }
  | { B: string }
  | { BOOL: boolean }
  | { NULL: true }
  | { SS: string[] }
  | { NS: string[] }
  | { BS: string[] }
  | { L: AttributeValue[] }
  | { M: Record<string, AttributeValue> };

export type Item = Record<string, AttributeValue>;

export type KeyType = "S" | "N" | "B";

export const KEY_TYPES: { value: KeyType; label: string }[] = [
  { value: "S", label: "String" },
  { value: "N", label: "Number" },
  { value: "B", label: "Binary" },
];

export interface KeyAttribute {
  name: string;
  type: KeyType;
}

export type BillingMode = "PAY_PER_REQUEST" | "PROVISIONED";
export type TableClass = "STANDARD" | "STANDARD_INFREQUENT_ACCESS";
export type Projection = "ALL" | "KEYS_ONLY" | "INCLUDE";
export type StreamViewType = "KEYS_ONLY" | "NEW_IMAGE" | "OLD_IMAGE" | "NEW_AND_OLD_IMAGES";
/** The console's three encryption-at-rest choices. */
export type EncryptionType = "OWNED" | "AWS_MANAGED" | "CUSTOMER_MANAGED";

export const TABLE_CLASSES: { value: TableClass; label: string }[] = [
  { value: "STANDARD", label: "DynamoDB Standard" },
  { value: "STANDARD_INFREQUENT_ACCESS", label: "DynamoDB Standard-IA" },
];

export const PROJECTIONS: { value: Projection; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "KEYS_ONLY", label: "Only keys" },
  { value: "INCLUDE", label: "Include" },
];

export const STREAM_VIEW_TYPES: { value: StreamViewType; label: string; description: string }[] = [
  { value: "KEYS_ONLY", label: "Key attributes only", description: "Only the key attributes of the modified item." },
  { value: "NEW_IMAGE", label: "New image", description: "The entire item, as it appears after it was modified." },
  { value: "OLD_IMAGE", label: "Old image", description: "The entire item, as it appeared before it was modified." },
  { value: "NEW_AND_OLD_IMAGES", label: "New and old images", description: "Both the new and the old images of the item." },
];

export const ENCRYPTION_TYPES: { value: EncryptionType; label: string; description: string }[] = [
  { value: "OWNED", label: "Owned by Amazon DynamoDB", description: "The key is owned and managed by DynamoDB. You are not charged an additional fee for using this key." },
  { value: "AWS_MANAGED", label: "AWS managed key", description: "Key alias: aws/dynamodb. The key is stored in your account and is managed by AWS Key Management Service (AWS KMS)." },
  { value: "CUSTOMER_MANAGED", label: "Stored in your account, and owned and managed by you", description: "The key is stored in your account and is owned and managed by you." },
];

export interface IndexInfo {
  name: string;
  type: "GSI" | "LSI";
  partitionKey?: KeyAttribute;
  sortKey?: KeyAttribute;
  projection: Projection;
  nonKeyAttributes: string[];
  status: string;
  backfilling?: boolean;
  readCapacity?: number;
  writeCapacity?: number;
  itemCount?: number;
  sizeBytes?: number;
}

/** What DescribeTable says about a table, in the shape the pages use. */
export interface TableSummary {
  name: string;
  arn: string;
  status: string;
  partitionKey?: KeyAttribute;
  sortKey?: KeyAttribute;
  billingMode: BillingMode;
  readCapacity?: number;
  writeCapacity?: number;
  itemCount: number;
  sizeBytes: number;
  createdAt?: string;
  tableClass: TableClass;
  deletionProtection: boolean;
  encryption: { type: EncryptionType; keyArn?: string };
  stream: { enabled: boolean; viewType?: StreamViewType; arn?: string; label?: string };
  replicas: { region: string; status: string }[];
  indexes: IndexInfo[];
}

export interface AutoScaling {
  min: number;
  max: number;
  target: number;
}

export interface StreamTrigger {
  uuid: string;
  functionName: string;
  functionArn: string;
  state: string;
  batchSize?: number;
  lastModified?: string;
}

/** The settings the table page loads besides DescribeTable, one call each. */
export interface TableSettings {
  ttl: { status: string; attribute?: string };
  pitr: { status: string; periodDays?: number; earliest?: string; latest?: string };
  tags: { key: string; value: string }[];
  /** One entry for the table (index null) and one per global secondary index. */
  contributorInsights: { index: string | null; status: string }[];
  kinesis: { streamArn: string; status: string; precision?: string }[];
  autoScaling: { read?: AutoScaling; write?: AutoScaling };
  policy: string | null;
  triggers: StreamTrigger[];
}

export interface BackupSummary {
  arn: string;
  name: string;
  table: string;
  tableArn?: string;
  status: string;
  type: string;
  sizeBytes?: number;
  createdAt?: string;
  expiresAt?: string;
}

export interface ExportSummary {
  arn: string;
  status: string;
  type: string;
  table?: string;
  bucket?: string;
  prefix?: string;
  format?: string;
  startedAt?: string;
  endedAt?: string;
  itemCount?: number;
  failure?: string;
}

export interface ImportSummary {
  arn: string;
  status: string;
  table?: string;
  source?: string;
  format?: string;
  startedAt?: string;
  endedAt?: string;
  importedCount?: number;
  errorCount?: number;
  failure?: string;
}

/** DynamoDB table and index names: 3 to 255 characters of letters, numbers, _ . - */
export function tableNameError(name: string): string | null {
  if (name.length < 3 || name.length > 255) return "Table names must be 3 to 255 characters long.";
  if (!/^[A-Za-z0-9_.-]+$/.test(name)) return "Use only letters, numbers, underscores (_), hyphens (-) and dots (.).";
  return null;
}

/** Index names: 3 to 255 characters of letters, numbers, _ . - */
export const indexNameError = (name: string) => tableNameError(name)?.replace("Table names", "Index names") ?? null;

/** The name the console suggests for an index: "<partition key>-<sort key>-index". */
export function defaultIndexName(partitionKey: string, sortKey?: string): string {
  return [partitionKey, sortKey, "index"].filter(Boolean).join("-");
}

/** Backup names: 3 to 255 characters of letters, numbers, _ . - */
export const backupNameError = (name: string) => tableNameError(name)?.replace("Table names", "Backup names") ?? null;

export function tagsError(tags: { key: string; value: string }[]): string | null {
  if (tags.length > 50) return "A table can have at most 50 tags.";
  const keys = new Set<string>();
  for (const t of tags) {
    if (!t.key) return "Enter a key for each tag.";
    if (t.key.length > 128) return `The tag key "${t.key.slice(0, 20)}…" is longer than 128 characters.`;
    if (t.value.length > 256) return `The value of tag "${t.key}" is longer than 256 characters.`;
    if (t.key.toLowerCase().startsWith("aws:")) return "Tag keys can't start with aws:.";
    if (keys.has(t.key)) return `The tag key "${t.key}" is used more than once.`;
    keys.add(t.key);
  }
  return null;
}

export const LIMITS = { capacity: { min: 1, max: 40000 }, target: { min: 20, max: 90 }, pitrDays: { min: 1, max: 35 } };

export function autoScalingError(a: AutoScaling, label: string): string | null {
  const { capacity, target } = LIMITS;
  if (!Number.isInteger(a.min) || a.min < capacity.min) return `${label}: the minimum capacity units must be a whole number of at least 1.`;
  if (!Number.isInteger(a.max) || a.max > capacity.max) return `${label}: the maximum capacity units must be a whole number up to ${capacity.max}.`;
  if (a.min > a.max) return `${label}: the minimum can't be more than the maximum.`;
  if (!Number.isInteger(a.target) || a.target < target.min || a.target > target.max) {
    return `${label}: the target utilization must be from ${target.min} to ${target.max} %.`;
  }
  return null;
}

export function capacityError(units: number, label: string): string | null {
  return Number.isInteger(units) && units >= LIMITS.capacity.min && units <= LIMITS.capacity.max
    ? null
    : `${label} must be a whole number from 1 to ${LIMITS.capacity.max}.`;
}

export function attributeNameError(name: string): string | null {
  if (!name) return "Enter an attribute name.";
  if (new TextEncoder().encode(name).length > 255) return "Key attribute names can be at most 255 bytes.";
  return null;
}

const TYPES = ["S", "N", "B", "BOOL", "NULL", "SS", "NS", "BS", "L", "M"] as const;

/** Checks one DynamoDB JSON value. Returns an error message naming the path, or null. */
export function attributeValueError(value: unknown, path: string): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return `${path}: expected a typed value such as {"S": "text"} or {"N": "42"}.`;
  }
  const keys = Object.keys(value);
  if (keys.length !== 1 || !TYPES.includes(keys[0] as (typeof TYPES)[number])) {
    return `${path}: use exactly one type key: ${TYPES.join(", ")}.`;
  }
  const type = keys[0];
  const v = (value as Record<string, unknown>)[type];
  switch (type) {
    case "S":
    case "B":
      return typeof v === "string" ? null : `${path}: ${type} must be a string.`;
    case "N":
      return typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))
        ? null
        : `${path}: N must be a number written as a string, like "42".`;
    case "BOOL":
      return typeof v === "boolean" ? null : `${path}: BOOL must be true or false.`;
    case "NULL":
      return v === true ? null : `${path}: NULL must be true.`;
    case "SS":
    case "BS":
    case "NS": {
      if (!Array.isArray(v) || v.length === 0 || v.some((x) => typeof x !== "string")) {
        return `${path}: ${type} must be a non-empty list of strings.`;
      }
      if (new Set(v).size !== v.length) return `${path}: sets can't contain duplicates.`;
      if (type === "NS" && v.some((x) => !Number.isFinite(Number(x)))) return `${path}: NS values must be numbers.`;
      return null;
    }
    case "L":
      if (!Array.isArray(v)) return `${path}: L must be a list.`;
      for (let i = 0; i < v.length; i++) {
        const e = attributeValueError(v[i], `${path}[${i}]`);
        if (e) return e;
      }
      return null;
    case "M":
      if (!v || typeof v !== "object" || Array.isArray(v)) return `${path}: M must be an object.`;
      for (const [k, x] of Object.entries(v)) {
        const e = attributeValueError(x, `${path}.${k}`);
        if (e) return e;
      }
      return null;
  }
  return null;
}

/** Checks a whole item, including that the key attributes are present with the right types. */
export function itemError(item: unknown, keys: KeyAttribute[]): string | null {
  if (!item || typeof item !== "object" || Array.isArray(item)) return "The item must be a JSON object.";
  for (const key of keys) {
    const value = (item as Record<string, unknown>)[key.name];
    if (!value) return `The item needs its key attribute "${key.name}".`;
    if (!(key.type in (value as object))) return `"${key.name}" must be of type ${key.type}.`;
  }
  for (const [name, value] of Object.entries(item)) {
    const e = attributeValueError(value, name);
    if (e) return e;
  }
  return null;
}

/** A short, readable form of a value for table cells. */
export function displayValue(value: AttributeValue | undefined): string {
  if (!value) return "";
  if ("S" in value) return value.S;
  if ("N" in value) return value.N;
  if ("B" in value) return `(binary) ${value.B.slice(0, 16)}${value.B.length > 16 ? "…" : ""}`;
  if ("BOOL" in value) return String(value.BOOL);
  if ("NULL" in value) return "null";
  if ("SS" in value) return `[${value.SS.map((s) => JSON.stringify(s)).join(", ")}]`;
  if ("NS" in value) return `[${value.NS.join(", ")}]`;
  if ("BS" in value) return `${value.BS.length} binary values`;
  if ("L" in value) return `[${value.L.length} item${value.L.length === 1 ? "" : "s"}]`;
  if ("M" in value) return `{${Object.keys(value.M).length} attribute${Object.keys(value.M).length === 1 ? "" : "s"}}`;
  return JSON.stringify(value);
}

/** The key attributes of an item, used to edit or delete it. */
export function keyOf(item: Item, keys: KeyAttribute[]): Item {
  return Object.fromEntries(keys.map((k) => [k.name, item[k.name]]));
}

export const SORT_OPERATORS = [
  { value: "=", label: "Equal to" },
  { value: "<", label: "Less than" },
  { value: "<=", label: "Less than or equal to" },
  { value: ">", label: "Greater than" },
  { value: ">=", label: "Greater than or equal to" },
  { value: "between", label: "Between" },
  { value: "begins_with", label: "Begins with" },
] as const;

export type SortOperator = (typeof SORT_OPERATORS)[number]["value"];

// ---------- Filters, as the Explore items page builds them ----------

export type FilterType = "S" | "N" | "B" | "BOOL" | "NULL";
export type FilterCondition =
  | "="
  | "<>"
  | "<="
  | "<"
  | ">="
  | ">"
  | "between"
  | "exists"
  | "not_exists"
  | "contains"
  | "not_contains"
  | "begins_with";

export const FILTER_TYPES: { value: FilterType; label: string }[] = [
  { value: "S", label: "String" },
  { value: "N", label: "Number" },
  { value: "B", label: "Binary" },
  { value: "BOOL", label: "Boolean" },
  { value: "NULL", label: "Null" },
];

export const FILTER_CONDITIONS: { value: FilterCondition; label: string }[] = [
  { value: "=", label: "Equal to" },
  { value: "<>", label: "Not equal to" },
  { value: "<=", label: "Less than or equal to" },
  { value: "<", label: "Less than" },
  { value: ">=", label: "Greater than or equal to" },
  { value: ">", label: "Greater than" },
  { value: "between", label: "Between" },
  { value: "exists", label: "Exists" },
  { value: "not_exists", label: "Not exists" },
  { value: "contains", label: "Contains" },
  { value: "not_contains", label: "Not contains" },
  { value: "begins_with", label: "Begins with" },
];

export interface Filter {
  attribute: string;
  type: FilterType;
  condition: FilterCondition;
  value: string;
  value2?: string;
}

/** Whether a condition takes no value (Exists, Not exists). */
export const filterNeedsValue = (c: FilterCondition) => c !== "exists" && c !== "not_exists";

function typedValue(type: FilterType, raw: string): AttributeValue {
  if (type === "BOOL") return { BOOL: raw === "true" };
  if (type === "NULL") return { NULL: true };
  return { [type]: raw } as AttributeValue;
}

export function filterError(f: Filter): string | null {
  if (!f.attribute) return "Enter an attribute name for each filter.";
  if (!filterNeedsValue(f.condition)) return null;
  if (f.type === "NULL" && f.condition !== "=" && f.condition !== "<>") return `"${f.attribute}": a Null filter can only be Equal to or Not equal to.`;
  if (f.type === "BOOL" && f.value !== "true" && f.value !== "false") return `"${f.attribute}": a Boolean filter needs true or false.`;
  if (f.type === "N" && (f.value.trim() === "" || !Number.isFinite(Number(f.value)))) return `"${f.attribute}": enter a number.`;
  if (f.type !== "NULL" && f.type !== "BOOL" && f.value === "") return `"${f.attribute}": enter a value.`;
  if (f.condition === "between") {
    if (!f.value2) return `"${f.attribute}": enter both values for Between.`;
    if (f.type === "N" && !Number.isFinite(Number(f.value2))) return `"${f.attribute}": enter a number.`;
  }
  return null;
}

/** Builds a FilterExpression with placeholder names and values, the way the console does. */
export function buildFilterExpression(filters: Filter[]): { expression: string; names: Record<string, string>; values: Item } | null {
  if (!filters.length) return null;
  const names: Record<string, string> = {};
  const values: Item = {};
  const parts = filters.map((f, i) => {
    const n = `#f${i}`;
    const v = `:f${i}`;
    names[n] = f.attribute;
    if (f.condition === "exists") return `attribute_exists(${n})`;
    if (f.condition === "not_exists") return `attribute_not_exists(${n})`;
    values[v] = typedValue(f.type, f.value);
    switch (f.condition) {
      case "between":
        values[`${v}b`] = typedValue(f.type, f.value2 ?? "");
        return `${n} BETWEEN ${v} AND ${v}b`;
      case "contains":
        return `contains(${n}, ${v})`;
      case "not_contains":
        return `NOT contains(${n}, ${v})`;
      case "begins_with":
        return `begins_with(${n}, ${v})`;
      default:
        return `${n} ${f.condition} ${v}`;
    }
  });
  return { expression: parts.join(" AND "), names, values };
}

// ---------- Plain JSON <-> DynamoDB JSON ----------

/** DynamoDB JSON to ordinary JSON, as the item editor shows it with "View DynamoDB JSON" off. */
export function toPlain(value: AttributeValue): unknown {
  if ("S" in value) return value.S;
  if ("N" in value) return Number(value.N);
  if ("B" in value) return value.B;
  if ("BOOL" in value) return value.BOOL;
  if ("NULL" in value) return null;
  if ("SS" in value) return [...value.SS];
  if ("NS" in value) return value.NS.map(Number);
  if ("BS" in value) return [...value.BS];
  if ("L" in value) return value.L.map(toPlain);
  return Object.fromEntries(Object.entries(value.M).map(([k, v]) => [k, toPlain(v)]));
}

export const itemToPlain = (item: Item) => Object.fromEntries(Object.entries(item).map(([k, v]) => [k, toPlain(v)]));

/**
 * Ordinary JSON to DynamoDB JSON. Plain JSON has no sets or binary, so lists become L and text
 * becomes S; the console's plain view works the same way.
 */
export function fromPlain(value: unknown, path = "item"): AttributeValue {
  if (value === null) return { NULL: true };
  if (typeof value === "string") return { S: value };
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`${path}: numbers must be finite.`);
    return { N: String(value) };
  }
  if (typeof value === "boolean") return { BOOL: value };
  if (Array.isArray(value)) return { L: value.map((v, i) => fromPlain(v, `${path}[${i}]`)) };
  if (typeof value === "object") {
    return { M: Object.fromEntries(Object.entries(value as object).map(([k, v]) => [k, fromPlain(v, `${path}.${k}`)])) };
  }
  throw new Error(`${path}: unsupported value.`);
}

export function plainToItem(value: unknown): Item {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("The item must be a JSON object.");
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fromPlain(v, k)]));
}

// ---------- The item editor's form view ----------

export type AttributeType = "S" | "N" | "B" | "BOOL" | "NULL" | "SS" | "NS" | "BS" | "L" | "M";

export const ATTRIBUTE_TYPES: { value: AttributeType; label: string }[] = [
  { value: "S", label: "String" },
  { value: "N", label: "Number" },
  { value: "B", label: "Binary" },
  { value: "BOOL", label: "Boolean" },
  { value: "NULL", label: "Null" },
  { value: "SS", label: "String set" },
  { value: "NS", label: "Number set" },
  { value: "BS", label: "Binary set" },
  { value: "L", label: "List" },
  { value: "M", label: "Map" },
];

/** One attribute in the form. `text` holds S/N/B, `bool` BOOL, `items` sets, `children` L and M. */
export interface FormAttribute {
  name: string;
  type: AttributeType;
  text: string;
  bool: boolean;
  items: string[];
  children: FormAttribute[];
}

export const newFormAttribute = (type: AttributeType, name = ""): FormAttribute => ({ name, type, text: "", bool: true, items: [], children: [] });

export function toFormAttribute(name: string, value: AttributeValue): FormAttribute {
  const a = newFormAttribute(Object.keys(value)[0] as AttributeType, name);
  if ("S" in value) a.text = value.S;
  else if ("N" in value) a.text = value.N;
  else if ("B" in value) a.text = value.B;
  else if ("BOOL" in value) a.bool = value.BOOL;
  else if ("SS" in value) a.items = [...value.SS];
  else if ("NS" in value) a.items = [...value.NS];
  else if ("BS" in value) a.items = [...value.BS];
  else if ("L" in value) a.children = value.L.map((v) => toFormAttribute("", v));
  else if ("M" in value) a.children = Object.entries(value.M).map(([k, v]) => toFormAttribute(k, v));
  return a;
}

export const itemToForm = (item: Item) => Object.entries(item).map(([k, v]) => toFormAttribute(k, v));

export function fromFormAttribute(a: FormAttribute): AttributeValue {
  switch (a.type) {
    case "S":
      return { S: a.text };
    case "N":
      return { N: a.text.trim() };
    case "B":
      return { B: a.text };
    case "BOOL":
      return { BOOL: a.bool };
    case "NULL":
      return { NULL: true };
    case "SS":
      return { SS: a.items };
    case "NS":
      return { NS: a.items.map((x) => x.trim()) };
    case "BS":
      return { BS: a.items };
    case "L":
      return { L: a.children.map(fromFormAttribute) };
    case "M":
      return { M: Object.fromEntries(a.children.map((c) => [c.name, fromFormAttribute(c)])) };
  }
}

/** The item a form describes, or an error naming the first problem. */
export function formToItem(attrs: FormAttribute[], keys: KeyAttribute[]): { item: Item } | { error: string } {
  const check = (list: FormAttribute[], path: string, named: boolean): string | null => {
    const seen = new Set<string>();
    for (const a of list) {
      if (named) {
        if (!a.name) return `${path || "The item"}: every attribute needs a name.`;
        if (seen.has(a.name)) return `${path || "The item"}: the attribute "${a.name}" appears more than once.`;
        seen.add(a.name);
      }
      if (a.type === "L" || a.type === "M") {
        const e = check(a.children, `${path}${path ? "." : ""}${a.name || "[]"}`, a.type === "M");
        if (e) return e;
      }
    }
    return null;
  };
  const e = check(attrs, "", true);
  if (e) return { error: e };
  const item = Object.fromEntries(attrs.map((a) => [a.name, fromFormAttribute(a)])) as Item;
  const problem = itemError(item, keys);
  return problem ? { error: problem } : { item };
}

// ---------- CSV, for "Download results to CSV" ----------

function csvCell(value: AttributeValue | undefined): string {
  if (!value) return "";
  const text = "S" in value ? value.S : "N" in value ? value.N : "BOOL" in value ? String(value.BOOL) : JSON.stringify(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Items as CSV: key attributes first, then every other attribute name in first-seen order. */
export function itemsToCsv(items: Item[], keys: KeyAttribute[]): string {
  const columns = keys.map((k) => k.name);
  for (const item of items) for (const name of Object.keys(item)) if (!columns.includes(name)) columns.push(name);
  const head = columns.map((c) => csvCell({ S: c })).join(",");
  return [head, ...items.map((item) => columns.map((c) => csvCell(item[c])).join(","))].join("\n") + "\n";
}

/** Bytes as the console shows a table's size. */
export function sizeLabel(bytes: number | undefined): string {
  if (bytes === undefined) return "-";
  if (bytes < 1000) return `${bytes} bytes`;
  const units = ["kilobytes", "megabytes", "gigabytes", "terabytes"];
  let v = bytes;
  let i = -1;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${v.toFixed(1)} ${units[i]}`;
}

/** The console's labels for capacity mode. */
export const capacityModeLabel = (m: BillingMode) => (m === "PAY_PER_REQUEST" ? "On-demand" : "Provisioned");
