import "server-only";
import {
  consumerNameError,
  FIREHOSE_COMPRESSIONS,
  firehoseBufferError,
  firehoseNameError,
  partitionKeyError,
  resourcePolicyJsonError,
  retentionHoursError,
  SHARD_LEVEL_METRICS,
  shardCountError,
  streamNameError,
  type FirehoseCompression,
  type FirehoseSourceType,
  type ShardIteratorMode,
  type StreamMode,
  type TagPair,
} from "@/lib/kinesis";
import { HttpError } from "@/server/http";
import { obj } from "@/server/routes/sqs";
import type { CreateFirehoseInput } from "@/server/services/firehose";
import type { UpdateDataStreamInput } from "@/server/services/kinesis";

export { obj };

const bad = (message: string) => new HttpError(400, "ValidationException", message);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const check = <T,>(value: T, problem: string | null): T => {
  if (problem) throw bad(problem);
  return value;
};

const VALID_COMPRESSIONS = new Set<string>(FIREHOSE_COMPRESSIONS);
const VALID_METRICS = new Set<string>(SHARD_LEVEL_METRICS);
const VALID_ITERATOR_MODES = new Set<ShardIteratorMode>([
  "TRIM_HORIZON",
  "LATEST",
  "AT_SEQUENCE_NUMBER",
  "AFTER_SEQUENCE_NUMBER",
  "AT_TIMESTAMP",
]);

export function nameQuery(request: Request, label = "stream"): string {
  const name = new URL(request.url).searchParams.get("name")?.trim() ?? "";
  if (!name) throw bad(`Specify a ${label} name.`);
  return name;
}

export function tagsParam(v: unknown): TagPair[] {
  return (Array.isArray(v) ? v : [])
    .map((x) => ({ key: str(obj(x).key).trim(), value: str(obj(x).value) }))
    .filter((t) => Boolean(t.key));
}

export function createDataStreamParam(v: unknown) {
  const x = obj(v);
  const name = check(str(x.name).trim(), streamNameError(str(x.name).trim()));
  const mode: StreamMode = x.mode === "PROVISIONED" ? "PROVISIONED" : "ON_DEMAND";
  const shardCount = mode === "PROVISIONED" ? Math.round(num(x.shardCount, 1)) : undefined;
  check(shardCount ?? 1, shardCountError(mode, shardCount ?? 1));
  return { name, mode, shardCount, tags: tagsParam(x.tags) };
}

export function updateDataStreamParam(v: unknown, fallbackName?: string): UpdateDataStreamInput {
  const x = obj(v);
  const name = str(x.name).trim() || fallbackName || "";
  if (!name) throw bad("Specify a data stream name.");

  if (x.kind === "mode") {
    const mode: StreamMode = x.mode === "PROVISIONED" ? "PROVISIONED" : "ON_DEMAND";
    return { name, kind: "mode", mode };
  }
  if (x.kind === "shards") {
    const shardCount = Math.round(num(x.shardCount, 0));
    check(shardCount, shardCountError("PROVISIONED", shardCount));
    return { name, kind: "shards", shardCount };
  }
  if (x.kind === "retention") {
    const retentionHours = Math.round(num(x.retentionHours, 0));
    check(retentionHours, retentionHoursError(retentionHours));
    return { name, kind: "retention", retentionHours };
  }
  if (x.kind === "encryption") {
    return {
      name,
      kind: "encryption",
      enabled: x.enabled === true,
      kmsKeyId: str(x.kmsKeyId).trim() || undefined,
    };
  }
  if (x.kind === "monitoring") {
    const metrics = (Array.isArray(x.metrics) ? x.metrics : [])
      .filter((m): m is string => typeof m === "string" && VALID_METRICS.has(m));
    return { name, kind: "monitoring", metrics };
  }
  if (x.kind === "policy") {
    const policy = str(x.policy);
    check(policy, resourcePolicyJsonError(policy));
    return { name, kind: "policy", policy };
  }
  if (x.kind === "tags") {
    return { name, kind: "tags", tags: tagsParam(x.tags) };
  }
  throw bad("Unsupported data stream update kind.");
}

export function consumerNameParam(v: unknown): string {
  const name = str(v).trim();
  return check(name, consumerNameError(name));
}

export function putStreamRecordsParam(v: unknown) {
  const x = obj(v);
  const streamName = str(x.streamName).trim();
  if (!streamName) throw bad("Specify a data stream name.");
  const rawRecords = Array.isArray(x.records) ? x.records : [];
  if (!rawRecords.length || rawRecords.length > 500) {
    throw bad("Provide between 1 and 500 records.");
  }
  const records = rawRecords.map((item) => {
    const r = obj(item);
    const partitionKey = check(str(r.partitionKey).trim(), partitionKeyError(str(r.partitionKey).trim()));
    const data = str(r.data);
    if (!data) throw bad("Record data cannot be empty.");
    return { partitionKey, data, isBase64: r.isBase64 === true };
  });
  return { streamName, records };
}

export function iteratorModeParam(v: string | null): ShardIteratorMode {
  return v && VALID_ITERATOR_MODES.has(v as ShardIteratorMode) ? (v as ShardIteratorMode) : "TRIM_HORIZON";
}

export function createFirehoseParam(v: unknown): CreateFirehoseInput {
  const x = obj(v);
  const name = check(str(x.name).trim(), firehoseNameError(str(x.name).trim()));
  const sourceType: FirehoseSourceType = x.sourceType === "KinesisStreamAsSource" ? "KinesisStreamAsSource" : "DirectPut";
  const sourceKinesisStreamArn = str(x.sourceKinesisStreamArn).trim() || undefined;
  if (sourceType === "KinesisStreamAsSource" && !sourceKinesisStreamArn) {
    throw bad("Choose a source Kinesis data stream.");
  }
  const bucketName = str(x.bucketName).trim();
  if (!bucketName) throw bad("Choose a destination S3 bucket.");

  const bufferSizeMBs = Math.round(num(x.bufferSizeMBs, 1));
  const bufferIntervalSeconds = Math.round(num(x.bufferIntervalSeconds, 5));
  check(bufferSizeMBs, firehoseBufferError(bufferSizeMBs, bufferIntervalSeconds));

  const compRaw = str(x.compressionFormat).trim();
  const compressionFormat: FirehoseCompression = VALID_COMPRESSIONS.has(compRaw)
    ? (compRaw as FirehoseCompression)
    : "UNCOMPRESSED";

  return {
    name,
    sourceType,
    sourceKinesisStreamArn,
    bucketName,
    prefix: str(x.prefix).trim() || undefined,
    errorOutputPrefix: str(x.errorOutputPrefix).trim() || undefined,
    bufferSizeMBs,
    bufferIntervalSeconds,
    compressionFormat,
    lambdaProcessorArn: str(x.lambdaProcessorArn).trim() || undefined,
    roleArn: str(x.roleArn).trim() || "auto",
    tags: tagsParam(x.tags),
  };
}

export function putFirehoseRecordsParam(v: unknown) {
  const x = obj(v);
  const name = str(x.name).trim();
  if (!name) throw bad("Specify a Firehose stream name.");
  const rawRecords = Array.isArray(x.records) ? x.records : [];
  const records = rawRecords.filter((r): r is string => typeof r === "string" && r.length > 0);
  if (!records.length || records.length > 500) {
    throw bad("Provide between 1 and 500 non-empty records.");
  }
  return { name, records, appendNewline: x.appendNewline !== false };
}
