/**
 * Shared types, S3 bucket policy builder, CloudTrailEvent JSON parser, and validators
 * for AWS CloudTrail. Pure functions: safe in browser and server.
 */

export interface TagPair {
  key: string;
  value: string;
}

export const LOOKUP_ATTRIBUTE_KEYS = [
  "EventName",
  "EventSource",
  "Username",
  "ResourceType",
  "ResourceName",
  "ReadOnly",
  "EventId",
  "AccessKeyId",
] as const;

export type LookupAttributeKey = (typeof LOOKUP_ATTRIBUTE_KEYS)[number];

export const READ_WRITE_TYPES = ["All", "ReadOnly", "WriteOnly"] as const;
export type ReadWriteType = (typeof READ_WRITE_TYPES)[number];

export interface TrailSummaryItem {
  name: string;
  arn: string;
  s3BucketName: string;
  s3KeyPrefix?: string;
  homeRegion: string;
  isMultiRegionTrail: boolean;
  includeGlobalServiceEvents: boolean;
  logFileValidationEnabled: boolean;
  isLogging: boolean;
  latestDeliveryTime?: string;
  latestDeliveryError?: string;
  cloudWatchLogsLogGroupArn?: string;
}

export interface DeliveredTrailLogItem {
  key: string;
  size: number;
  lastModified?: string;
}

export interface TrailDetails extends TrailSummaryItem {
  readWriteType: ReadWriteType;
  includeManagementEvents: boolean;
  deliveredLogs: DeliveredTrailLogItem[];
  tags: TagPair[];
}

export interface CloudTrailEventResource {
  resourceType?: string;
  resourceName?: string;
  consoleHref: string | null;
}

export interface CloudTrailEventItem {
  eventId: string;
  eventName: string;
  eventSource: string;
  eventTime?: string;
  username: string;
  accessKeyId?: string;
  readOnly: boolean;
  resources: CloudTrailEventResource[];
  rawEvent?: string;
  parsedEvent?: Record<string, unknown>;
}

export interface EventDataStoreItem {
  arn: string;
  id: string;
  name: string;
  status: string;
  multiRegionEnabled: boolean;
  retentionPeriod: number;
  terminationProtectionEnabled: boolean;
  createdTimestamp?: string;
  updatedTimestamp?: string;
}

export function buildCloudTrailBucketPolicyStatements(bucketName: string): Record<string, unknown>[] {
  return [
    {
      Sid: "AWSCloudTrailAclCheck",
      Effect: "Allow",
      Principal: { Service: "cloudtrail.amazonaws.com" },
      Action: "s3:GetBucketAcl",
      Resource: `arn:aws:s3:::${bucketName}`,
    },
    {
      Sid: "AWSCloudTrailWrite",
      Effect: "Allow",
      Principal: { Service: "cloudtrail.amazonaws.com" },
      Action: "s3:PutObject",
      Resource: `arn:aws:s3:::${bucketName}/*`,
    },
  ];
}

export function parseCloudTrailEventJson(raw?: string): Record<string, unknown> | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

export function trailFormError(input: { name: string; s3BucketName: string }): string | null {
  const n = input.name.trim();
  if (!n) return "Enter a trail name.";
  if (n.length < 3 || n.length > 128 || !/^[A-Za-z0-9._-]+$/.test(n)) {
    return "Trail name must be 3–128 characters (letters, numbers, periods, hyphens, or underscores).";
  }
  const b = input.s3BucketName.trim();
  if (!b) return "Select or enter an S3 bucket name for trail log delivery.";
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(b)) {
    return "S3 bucket name must be 3–63 lowercase letters, numbers, dots, or hyphens.";
  }
  return null;
}

export function eventDataStoreFormError(input: { name: string; retentionPeriod: number }): string | null {
  const n = input.name.trim();
  if (!n) return "Enter an event data store name.";
  if (n.length < 3 || n.length > 128 || !/^[A-Za-z0-9._-]+$/.test(n)) {
    return "Event data store name must be 3–128 characters (letters, numbers, periods, hyphens, or underscores).";
  }
  if (!Number.isInteger(input.retentionPeriod) || input.retentionPeriod < 7 || input.retentionPeriod > 3653) {
    return "Retention period must be between 7 and 3653 days.";
  }
  return null;
}
