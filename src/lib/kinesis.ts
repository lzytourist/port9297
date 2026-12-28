/**
 * Shared types, status indicators, ARN helpers, demo templates, and validators
 * for Amazon Kinesis Data Streams and Amazon Data Firehose.
 * Pure functions: safe in browser and server.
 */

export interface TagPair {
  key: string;
  value: string;
}

// ---------- Kinesis Data Streams ----------

export type StreamMode = "ON_DEMAND" | "PROVISIONED";

export type ShardIteratorMode =
  | "TRIM_HORIZON"
  | "LATEST"
  | "AT_SEQUENCE_NUMBER"
  | "AFTER_SEQUENCE_NUMBER"
  | "AT_TIMESTAMP";

export const SHARD_LEVEL_METRICS = [
  "IncomingBytes",
  "IncomingRecords",
  "OutgoingBytes",
  "OutgoingRecords",
  "WriteProvisionedThroughputExceeded",
  "ReadProvisionedThroughputExceeded",
  "IteratorAgeMilliseconds",
] as const;

export type ShardLevelMetric = (typeof SHARD_LEVEL_METRICS)[number];

export interface DataStreamSummary {
  name: string;
  arn: string;
  status: string;
  mode: StreamMode;
  openShardCount?: number;
  retentionHours?: number;
  encryptionType?: "NONE" | "KMS";
  kmsKeyId?: string;
  consumerCount?: number;
  createdAt?: string;
}

export interface ShardInfo {
  shardId: string;
  parentShardId?: string;
  adjacentParentShardId?: string;
  startingHashKey: string;
  endingHashKey: string;
  startingSequenceNumber: string;
  endingSequenceNumber?: string;
  closed: boolean;
}

export interface StreamConsumerInfo {
  name: string;
  arn: string;
  status: string;
  createdAt?: string;
}

export interface DataStreamDetails extends DataStreamSummary {
  shards: ShardInfo[];
  enhancedMetrics: string[];
  consumers: StreamConsumerInfo[];
  resourcePolicy: string | null;
  tags: TagPair[];
}

export interface StreamRecordView {
  sequenceNumber: string;
  partitionKey: string;
  arrivalTimestamp?: string;
  dataText: string;
  dataBase64: string;
  isBinary: boolean;
  byteLength: number;
}

export interface GetStreamRecordsResult {
  records: StreamRecordView[];
  nextShardIterator: string | null;
  millisBehindLatest: number;
}

// ---------- Amazon Data Firehose ----------

export type FirehoseSourceType = "DirectPut" | "KinesisStreamAsSource";

export type FirehoseCompression = "UNCOMPRESSED" | "GZIP" | "ZIP" | "Snappy" | "HADOOP_SNAPPY";

export const FIREHOSE_COMPRESSIONS: FirehoseCompression[] = [
  "UNCOMPRESSED",
  "GZIP",
  "ZIP",
  "Snappy",
  "HADOOP_SNAPPY",
];

export interface FirehoseSummary {
  name: string;
  arn: string;
  status: string;
  sourceType: FirehoseSourceType;
  sourceKinesisStreamArn?: string;
  destinationBucketArn?: string;
  destinationBucketName?: string;
  prefix?: string;
  compressionFormat?: string;
  createdAt?: string;
}

export interface FirehoseDetails extends FirehoseSummary {
  versionId: string;
  destinationId: string;
  roleArn?: string;
  sourceRoleArn?: string;
  errorOutputPrefix?: string;
  bufferSizeMBs: number;
  bufferIntervalSeconds: number;
  encryptionStatus: string;
  encryptionKeyType?: string;
  encryptionKeyArn?: string;
  lambdaProcessorArn?: string;
  processingEnabled: boolean;
  tags: TagPair[];
}

export interface DeliveredS3Object {
  key: string;
  size: number;
  lastModified?: string;
}

// ---------- Deterministic Demo Record Templates ----------

export interface DemoTemplate {
  id: string;
  label: string;
  records: { partitionKey: string; data: string }[];
}

export const DEMO_TEMPLATES: readonly DemoTemplate[] = [
  {
    id: "orders",
    label: "E-commerce order events (3 records)",
    records: [
      {
        partitionKey: "order-1001",
        data: JSON.stringify({ event: "order_placed", orderId: "ORD-1001", customerId: "cust-42", total: 129.95, currency: "USD" }),
      },
      {
        partitionKey: "order-1002",
        data: JSON.stringify({ event: "payment_captured", orderId: "ORD-1002", customerId: "cust-19", total: 54.0, currency: "USD" }),
      },
      {
        partitionKey: "order-1003",
        data: JSON.stringify({ event: "order_shipped", orderId: "ORD-1003", carrier: "UPS", trackingId: "1Z999AA10123456784" }),
      },
    ],
  },
  {
    id: "clickstream",
    label: "Web analytics clickstream (3 records)",
    records: [
      {
        partitionKey: "session-a1",
        data: JSON.stringify({ event: "page_view", sessionId: "sess-a1", path: "/products/cloud-101", referrer: "search" }),
      },
      {
        partitionKey: "session-b2",
        data: JSON.stringify({ event: "add_to_cart", sessionId: "sess-b2", sku: "SKU-440", quantity: 2 }),
      },
      {
        partitionKey: "session-a1",
        data: JSON.stringify({ event: "checkout_started", sessionId: "sess-a1", items: 1, value: 49.0 }),
      },
    ],
  },
  {
    id: "iot",
    label: "IoT sensor telemetry (3 records)",
    records: [
      {
        partitionKey: "sensor-west-01",
        data: JSON.stringify({ deviceId: "sensor-west-01", tempC: 22.4, humidityPct: 48.1, status: "ok" }),
      },
      {
        partitionKey: "sensor-west-02",
        data: JSON.stringify({ deviceId: "sensor-west-02", tempC: 27.9, humidityPct: 52.0, status: "warn" }),
      },
      {
        partitionKey: "sensor-east-01",
        data: JSON.stringify({ deviceId: "sensor-east-01", tempC: 19.8, humidityPct: 44.5, status: "ok" }),
      },
    ],
  },
];

// ---------- Status & ARN Helpers ----------

export type KinesisStatusType = "success" | "in-progress" | "error" | "stopped" | "pending";

export function kinesisStatusIndicator(status: string): { type: KinesisStatusType; label: string } {
  const s = (status || "").toUpperCase();
  if (s === "ACTIVE" || s === "ENABLED") return { type: "success", label: s };
  if (s === "CREATING" || s === "UPDATING" || s === "DELETING" || s === "ENABLING" || s === "DISABLING") {
    return { type: "in-progress", label: s };
  }
  if (s === "FAILED" || s === "SUSPENDED" || s === "FAILURE") return { type: "error", label: s };
  if (s === "DISABLED") return { type: "stopped", label: s };
  return { type: "pending", label: status || "UNKNOWN" };
}

const TRANSITIONAL_STATES = new Set(["CREATING", "UPDATING", "DELETING", "ENABLING", "DISABLING"]);

export function pollKinesis(statuses: (string | undefined)[]): number {
  return statuses.some((s) => Boolean(s && TRANSITIONAL_STATES.has(s.toUpperCase()))) ? 2000 : 0;
}

export function bucketNameFromArn(arn?: string): string {
  if (!arn) return "";
  return arn.startsWith("arn:aws:s3:::") ? arn.slice("arn:aws:s3:::".length) : arn;
}

export function streamNameFromArn(arn?: string): string {
  if (!arn) return "";
  const marker = ":stream/";
  const idx = arn.indexOf(marker);
  if (idx < 0) return arn;
  const rest = arn.slice(idx + marker.length);
  const slash = rest.indexOf("/");
  return slash >= 0 ? rest.slice(0, slash) : rest;
}

export function firehoseNameFromArn(arn?: string): string {
  if (!arn) return "";
  const marker = ":deliverystream/";
  const idx = arn.indexOf(marker);
  return idx >= 0 ? arn.slice(idx + marker.length) : arn;
}

// ---------- Validators ----------

export function streamNameError(name: string): string | null {
  if (!name) return "Enter a data stream name.";
  if (name.length > 128) return "Stream name must be 128 characters or fewer.";
  if (!/^[a-zA-Z0-9_.-]+$/.test(name)) {
    return "Stream name can contain only letters, digits, underscores (_), hyphens (-), and periods (.).";
  }
  return null;
}

export function shardCountError(mode: StreamMode, shards: number): string | null {
  if (mode === "ON_DEMAND") return null;
  if (!Number.isInteger(shards) || shards < 1 || shards > 500) {
    return "Provisioned shard count must be a whole number between 1 and 500.";
  }
  return null;
}

export function retentionHoursError(hours: number): string | null {
  if (!Number.isInteger(hours) || hours < 24 || hours > 8760) {
    return "Data retention period must be a whole number between 24 and 8,760 hours (365 days).";
  }
  return null;
}

export function consumerNameError(name: string): string | null {
  if (!name) return "Enter a consumer name.";
  if (name.length > 128) return "Consumer name must be 128 characters or fewer.";
  if (!/^[a-zA-Z0-9_.-]+$/.test(name)) {
    return "Consumer name can contain only letters, digits, underscores (_), hyphens (-), and periods (.).";
  }
  return null;
}

export function partitionKeyError(pk: string): string | null {
  if (!pk) return "Enter a partition key.";
  if (pk.length > 256) return "Partition key must be 256 characters or fewer.";
  return null;
}

export function resourcePolicyJsonError(policy: string): string | null {
  const trimmed = policy.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return "Resource policy must be a JSON object.";
    }
    if (!Array.isArray((parsed as { Statement?: unknown }).Statement)) {
      return 'Resource policy must contain a "Statement" array.';
    }
    return null;
  } catch {
    return "Resource policy must be valid JSON.";
  }
}

export function firehoseNameError(name: string): string | null {
  if (!name) return "Enter a Firehose stream name.";
  if (name.length > 64) return "Firehose stream name must be 64 characters or fewer.";
  if (!/^[a-zA-Z0-9_.-]+$/.test(name)) {
    return "Firehose stream name can contain only letters, digits, underscores (_), hyphens (-), and periods (.).";
  }
  return null;
}

export function firehoseBufferError(sizeMBs: number, intervalSeconds: number): string | null {
  if (!Number.isInteger(sizeMBs) || sizeMBs < 1 || sizeMBs > 128) {
    return "Buffer size must be a whole number between 1 and 128 MiB.";
  }
  if (!Number.isInteger(intervalSeconds) || intervalSeconds < 1 || intervalSeconds > 900) {
    return "Buffer interval must be a whole number between 1 and 900 seconds.";
  }
  return null;
}
