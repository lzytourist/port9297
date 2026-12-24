import "server-only";
import {
  attributeNameError,
  autoScalingError,
  backupNameError,
  capacityError,
  FILTER_CONDITIONS,
  FILTER_TYPES,
  filterError,
  indexNameError,
  LIMITS,
  STREAM_VIEW_TYPES,
  tableNameError,
  tagsError,
  type AutoScaling,
  type BillingMode,
  type Filter,
  type KeyAttribute,
  type Projection,
  type StreamViewType,
  type TableClass,
} from "@/lib/dynamodb";
import { HttpError } from "@/server/http";
import type { Capacity, CapacityInput, CreateIndexInput, CreateTableInput, EncryptionInput, IndexInput, KinesisInput } from "@/server/services/dynamodb";
import type { ExportInput, ImportInput, RestoreInput } from "@/server/services/dynamodb-extras";

const bad = (message: string, code = "InvalidParameter") => new HttpError(400, code, message);
export const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
export const str = (v: unknown) => (typeof v === "string" ? v : "");
const check = (problem: string | null, code = "InvalidParameter") => {
  if (problem) throw bad(problem, code);
};

export function tableNameParam(value: unknown): string {
  const name = str(value);
  check(tableNameError(name), "InvalidTableName");
  return name;
}

export function keyParam(value: unknown, label: string): KeyAttribute {
  const v = obj(value) ?? {};
  const name = str(v.name);
  if (!name) throw bad(`Enter the ${label.toLowerCase()} name.`, "InvalidKey");
  const problem = attributeNameError(name);
  if (problem) throw bad(`${label}: ${problem}`, "InvalidKey");
  if (v.type !== "S" && v.type !== "N" && v.type !== "B") throw bad(`${label}: choose String, Number or Binary.`, "InvalidKey");
  return { name, type: v.type };
}

const optionalKey = (value: unknown, label: string) => (obj(value) && str(obj(value)!.name) ? keyParam(value, label) : undefined);

export const billingParam = (v: unknown): BillingMode => (v === "PROVISIONED" ? "PROVISIONED" : "PAY_PER_REQUEST");

function autoScalingParam(value: unknown, label: string): AutoScaling | null {
  const v = obj(value);
  if (!v) return null;
  const a = { min: Number(v.min), max: Number(v.max), target: Number(v.target) };
  check(autoScalingError(a, label), "InvalidCapacity");
  return a;
}

export function capacityParam(value: unknown, label: string): Capacity {
  const v = obj(value) ?? {};
  const autoScaling = autoScalingParam(v.autoScaling, label);
  const units = autoScaling ? autoScaling.min : Number(v.units);
  if (!autoScaling) check(capacityError(units, `${label} capacity units`), "InvalidCapacity");
  return { units, autoScaling };
}

const unitsParam = (v: unknown, label: string) => {
  const n = Number(v);
  check(capacityError(n, label), "InvalidCapacity");
  return n;
};

export function encryptionParam(value: unknown): EncryptionInput {
  const v = obj(value) ?? {};
  const type = v.type === "AWS_MANAGED" || v.type === "CUSTOMER_MANAGED" ? v.type : "OWNED";
  if (type === "CUSTOMER_MANAGED" && !str(v.keyArn)) throw bad("Choose a KMS key, or enter its ARN.", "InvalidEncryption");
  return { type, keyArn: type === "CUSTOMER_MANAGED" ? str(v.keyArn) : undefined };
}

export function tagsParam(value: unknown): { key: string; value: string }[] {
  if (!Array.isArray(value)) throw bad("Send the tags as a list.");
  const tags = value.map((x) => ({ key: str(obj(x)?.key), value: str(obj(x)?.value) }));
  check(tagsError(tags), "InvalidTags");
  return tags;
}

function projectionParam(v: Record<string, unknown>): { projection: Projection; nonKeyAttributes: string[] } {
  const projection: Projection = v.projection === "KEYS_ONLY" || v.projection === "INCLUDE" ? v.projection : "ALL";
  const nonKeyAttributes = Array.isArray(v.nonKeyAttributes) ? v.nonKeyAttributes.filter((x): x is string => typeof x === "string" && x !== "") : [];
  if (projection === "INCLUDE" && !nonKeyAttributes.length) throw bad("Add at least one attribute to project, or choose another projection.", "InvalidProjection");
  if (nonKeyAttributes.length > 100) throw bad("You can project at most 100 attributes.", "InvalidProjection");
  return { projection, nonKeyAttributes };
}

export function indexParam(value: unknown, local = false): IndexInput {
  const v = obj(value) ?? {};
  const name = str(v.name);
  check(indexNameError(name), "InvalidIndexName");
  const sortKey = optionalKey(v.sortKey, "Sort key");
  if (local && !sortKey) throw bad(`${name}: a local index needs a sort key.`, "InvalidKey");
  return {
    name,
    partitionKey: local ? { name: "", type: "S" } : keyParam(v.partitionKey, "Partition key"),
    sortKey,
    ...projectionParam(v),
  };
}

export function createTableParam(value: unknown): CreateTableInput {
  const v = obj(value) ?? {};
  const name = tableNameParam(v.name);
  const partitionKey = keyParam(v.partitionKey, "Partition key");
  const sortKey = optionalKey(v.sortKey, "Sort key");
  if (sortKey?.name === partitionKey.name) throw bad("The sort key needs a different name from the partition key.", "InvalidKey");
  const billingMode = billingParam(v.billingMode);
  const provisioned = billingMode === "PROVISIONED";
  const globalIndexes = Array.isArray(v.globalIndexes) ? v.globalIndexes.map((i) => indexParam(i)) : [];
  const localIndexes = Array.isArray(v.localIndexes) ? v.localIndexes.map((i) => indexParam(i, true)) : [];
  if (localIndexes.length && !sortKey) throw bad("Local secondary indexes need a table with a sort key.", "InvalidIndex");
  if (globalIndexes.length > 20) throw bad("A table can have at most 20 global secondary indexes.", "InvalidIndex");
  if (localIndexes.length > 5) throw bad("A table can have at most 5 local secondary indexes.", "InvalidIndex");
  const names = [...globalIndexes, ...localIndexes].map((i) => i.name);
  if (new Set(names).size !== names.length) throw bad("Each index needs a different name.", "InvalidIndex");
  return {
    name,
    partitionKey,
    sortKey,
    tableClass: v.tableClass === "STANDARD_INFREQUENT_ACCESS" ? "STANDARD_INFREQUENT_ACCESS" : "STANDARD",
    billingMode,
    read: provisioned ? capacityParam(v.read, "Read") : { units: 0, autoScaling: null },
    write: provisioned ? capacityParam(v.write, "Write") : { units: 0, autoScaling: null },
    globalIndexes,
    localIndexes,
    encryption: encryptionParam(v.encryption),
    deletionProtection: v.deletionProtection === true,
    tags: v.tags === undefined ? [] : tagsParam(v.tags),
  };
}

export function capacitySettingParam(value: unknown): CapacityInput {
  const v = obj(value) ?? {};
  const billingMode = billingParam(v.billingMode);
  const provisioned = billingMode === "PROVISIONED";
  return {
    billingMode,
    read: provisioned ? capacityParam(v.read, "Read") : { units: 0, autoScaling: null },
    write: provisioned ? capacityParam(v.write, "Write") : { units: 0, autoScaling: null },
    sameForIndexes: v.sameForIndexes !== false,
  };
}

export function createIndexParam(value: unknown): CreateIndexInput {
  const v = obj(value) ?? {};
  const index = indexParam(v);
  return { ...index, read: obj(v.read) ? capacityParam(v.read, "Read") : { units: 1, autoScaling: null }, write: obj(v.write) ? capacityParam(v.write, "Write") : { units: 1, autoScaling: null } };
}

export function ttlParam(value: unknown): { enabled: boolean; attribute: string } {
  const v = obj(value) ?? {};
  const attribute = str(v.attribute);
  if (!attribute) throw bad("Enter the TTL attribute name.", "InvalidTtl");
  if (attribute.length > 255) throw bad("The TTL attribute name can be at most 255 characters.", "InvalidTtl");
  return { enabled: v.enabled === true, attribute };
}

export function pitrParam(value: unknown): { enabled: boolean; periodDays?: number } {
  const v = obj(value) ?? {};
  const enabled = v.enabled === true;
  if (!enabled) return { enabled };
  const days = Number(v.periodDays);
  if (!Number.isInteger(days) || days < LIMITS.pitrDays.min || days > LIMITS.pitrDays.max) {
    throw bad("The backup recovery period must be from 1 to 35 days.", "InvalidPitr");
  }
  return { enabled, periodDays: days };
}

export function streamParam(value: unknown): StreamViewType | null {
  if (value === null) return null;
  if (!STREAM_VIEW_TYPES.some((t) => t.value === value)) throw bad("Choose a view type.", "InvalidStream");
  return value as StreamViewType;
}

export function tableClassParam(value: unknown): TableClass {
  if (value !== "STANDARD" && value !== "STANDARD_INFREQUENT_ACCESS") throw bad("Choose a table class.");
  return value;
}

export function kinesisParam(value: unknown): KinesisInput {
  const v = obj(value) ?? {};
  if (str(v.disable)) return { disable: str(v.disable) };
  const streamArn = str(v.streamArn);
  if (!streamArn.startsWith("arn:aws:kinesis:")) throw bad("Choose a Kinesis data stream.", "InvalidStream");
  return { streamArn, precision: v.precision === "MICROSECOND" ? "MICROSECOND" : "MILLISECOND" };
}

export function policyParam(value: unknown): string | null {
  if (value === null) return null;
  const text = str(value);
  try {
    const parsed = JSON.parse(text);
    if (!obj(parsed)) throw new Error();
  } catch {
    throw bad("The policy must be a JSON object.", "MalformedPolicy");
  }
  if (new TextEncoder().encode(text).length > 20 * 1024) throw bad("The policy can be at most 20 KB.", "MalformedPolicy");
  return text;
}

export function filtersParam(value: unknown): Filter[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw bad("Send the filters as a list.", "InvalidFilter");
  return value.map((x) => {
    const v = obj(x) ?? {};
    const f: Filter = {
      attribute: str(v.attribute),
      type: (FILTER_TYPES.find((t) => t.value === v.type)?.value ?? "S") as Filter["type"],
      condition: (FILTER_CONDITIONS.find((c) => c.value === v.condition)?.value ?? "=") as Filter["condition"],
      value: str(v.value),
      value2: str(v.value2) || undefined,
    };
    check(filterError(f), "InvalidFilter");
    return f;
  });
}

export function backupNameParam(value: unknown): string {
  const name = str(value);
  check(backupNameError(name), "InvalidBackupName");
  return name;
}

export function restoreParam(value: unknown): RestoreInput {
  const v = obj(value) ?? {};
  const billingMode = v.billingMode === "PROVISIONED" || v.billingMode === "PAY_PER_REQUEST" ? v.billingMode : null;
  return {
    target: tableNameParam(v.target),
    withIndexes: v.withIndexes !== false,
    billingMode,
    read: billingMode === "PROVISIONED" ? unitsParam(v.read, "Read capacity units") : 0,
    write: billingMode === "PROVISIONED" ? unitsParam(v.write, "Write capacity units") : 0,
    encryption: obj(v.encryption) ? encryptionParam(v.encryption) : null,
  };
}

const isoParam = (v: unknown, label: string) => {
  const s = str(v);
  if (!s || Number.isNaN(Date.parse(s))) throw bad(`Enter a valid ${label}.`, "InvalidTime");
  return new Date(s).toISOString();
};

/** "s3://bucket/prefix" or a bare bucket name. */
export function s3UrlParam(value: unknown): { bucket: string; prefix: string } {
  const m = /^(?:s3:\/\/)?([a-z0-9][a-z0-9.-]{1,61}[a-z0-9])(?:\/(.*))?$/.exec(str(value).trim());
  if (!m) throw bad("Enter an S3 location like s3://bucket/prefix.", "InvalidS3Url");
  return { bucket: m[1], prefix: m[2] ?? "" };
}

export function exportParam(value: unknown): ExportInput {
  const v = obj(value) ?? {};
  const { bucket, prefix } = s3UrlParam(v.destination);
  const type = v.type === "INCREMENTAL_EXPORT" ? "INCREMENTAL_EXPORT" : "FULL_EXPORT";
  const input: ExportInput = {
    table: tableNameParam(v.table),
    bucket,
    prefix,
    type,
    exportTime: type === "FULL_EXPORT" && v.exportTime ? isoParam(v.exportTime, "export time") : null,
    format: v.format === "ION" ? "ION" : "DYNAMODB_JSON",
  };
  if (type === "INCREMENTAL_EXPORT") {
    input.from = isoParam(v.from, "start of the export period");
    input.to = isoParam(v.to, "end of the export period");
    const minutes = (Date.parse(input.to) - Date.parse(input.from)) / 60000;
    if (minutes < 15 || minutes > 24 * 60) throw bad("The export period must be from 15 minutes to 24 hours.", "InvalidTime");
    input.viewType = v.viewType === "NEW_IMAGE" ? "NEW_IMAGE" : "NEW_AND_OLD_IMAGES";
  }
  return input;
}

export function importParam(value: unknown): ImportInput {
  const v = obj(value) ?? {};
  const { bucket, prefix } = s3UrlParam(v.source);
  const format = v.format === "ION" || v.format === "CSV" ? v.format : "DYNAMODB_JSON";
  const billingMode = billingParam(v.billingMode);
  const partitionKey = keyParam(v.partitionKey, "Partition key");
  const sortKey = optionalKey(v.sortKey, "Sort key");
  const header = Array.isArray(v.csvHeader) ? v.csvHeader.map(str).filter(Boolean) : null;
  const delimiter = str(v.csvDelimiter) || ",";
  if (format === "CSV" && delimiter.length !== 1) throw bad("The CSV delimiter must be one character.", "InvalidCsv");
  return {
    bucket,
    prefix,
    compression: v.compression === "GZIP" || v.compression === "ZSTD" ? v.compression : "NONE",
    format,
    csvHeader: format === "CSV" && header?.length ? header : null,
    csvDelimiter: delimiter,
    table: tableNameParam(v.table),
    partitionKey,
    sortKey,
    billingMode,
    read: billingMode === "PROVISIONED" ? unitsParam(v.read, "Read capacity units") : 0,
    write: billingMode === "PROVISIONED" ? unitsParam(v.write, "Write capacity units") : 0,
  };
}
