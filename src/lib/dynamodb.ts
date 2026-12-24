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

export interface TableSummary {
  name: string;
  status?: string;
  partitionKey?: KeyAttribute;
  sortKey?: KeyAttribute;
  billingMode: "PAY_PER_REQUEST" | "PROVISIONED";
  readCapacity?: number;
  writeCapacity?: number;
  itemCount?: number;
  sizeBytes?: number;
  arn?: string;
  createdAt?: string;
  indexes: {
    name: string;
    type: "GSI" | "LSI";
    partitionKey?: KeyAttribute;
    sortKey?: KeyAttribute;
    projection?: string;
    status?: string;
  }[];
}

/** DynamoDB table and index names: 3 to 255 characters of letters, numbers, _ . - */
export function tableNameError(name: string): string | null {
  if (name.length < 3 || name.length > 255) return "Table names must be 3 to 255 characters long.";
  if (!/^[A-Za-z0-9_.-]+$/.test(name)) return "Use only letters, numbers, underscores (_), hyphens (-) and dots (.).";
  return null;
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
