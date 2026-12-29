/**
 * Shared types, verified AWS Managed Config Rule catalog, sample SelectResourceConfig SQL queries,
 * compliance status indicators, and validators for AWS Config.
 * Pure functions: safe in browser and server.
 */

export interface ManagedConfigRuleSpec {
  sourceIdentifier: string;
  defaultName: string;
  label: string;
  description: string;
  scopeResourceTypes: string[];
  defaultParameters?: string;
}

/** AWS Config Managed Rules verified to evaluate live resources in aws-emulator. */
export const MANAGED_CONFIG_RULES: ManagedConfigRuleSpec[] = [
  {
    sourceIdentifier: "S3_BUCKET_VERSIONING_ENABLED",
    defaultName: "s3-bucket-versioning-enabled",
    label: "s3-bucket-versioning-enabled",
    description: "Checks whether versioning is enabled for Amazon S3 buckets.",
    scopeResourceTypes: ["AWS::S3::Bucket"],
  },
  {
    sourceIdentifier: "S3_BUCKET_SERVER_SIDE_ENCRYPTION_ENABLED",
    defaultName: "s3-bucket-server-side-encryption-enabled",
    label: "s3-bucket-server-side-encryption-enabled",
    description: "Checks that Amazon S3 buckets have default server-side encryption enabled.",
    scopeResourceTypes: ["AWS::S3::Bucket"],
  },
  {
    sourceIdentifier: "REQUIRED_TAGS",
    defaultName: "required-tags",
    label: "required-tags",
    description: "Checks whether resources have the required tag keys specified in parameters.",
    scopeResourceTypes: ["AWS::S3::Bucket", "AWS::EC2::Instance", "AWS::DynamoDB::Table"],
    defaultParameters: JSON.stringify({ tag1Key: "Env" }, null, 2),
  },
];

export const SAMPLE_CONFIG_QUERIES: { id: string; label: string; sql: string }[] = [
  {
    id: "all-resources",
    label: "All discovered resources",
    sql: "SELECT resourceId, resourceType, resourceName, awsRegion",
  },
  {
    id: "s3-buckets",
    label: "All Amazon S3 buckets",
    sql: "SELECT resourceId, resourceType, resourceName WHERE resourceType = 'AWS::S3::Bucket'",
  },
  {
    id: "iam-roles",
    label: "All IAM roles",
    sql: "SELECT resourceId, resourceType, resourceName WHERE resourceType = 'AWS::IAM::Role'",
  },
  {
    id: "queues-topics",
    label: "SQS queues and SNS topics",
    sql: "SELECT resourceId, resourceType, resourceName WHERE resourceType IN ('AWS::SQS::Queue', 'AWS::SNS::Topic')",
  },
];

export interface ConfigRecorderStatusItem {
  configured: boolean;
  recorderName: string;
  roleArn?: string;
  s3BucketName?: string;
  deliveryChannelName?: string;
  allSupported: boolean;
  includeGlobalResourceTypes: boolean;
  recording: boolean;
  lastStatus?: string;
  lastStartTime?: string;
  lastStopTime?: string;
}

export interface DiscoveredResourceCountItem {
  resourceType: string;
  count: number;
}

export interface DiscoveredResourceItem {
  resourceType: string;
  resourceId: string;
  resourceName: string;
  consoleHref: string | null;
}

export interface ResourceConfigDetail {
  resourceType: string;
  resourceId: string;
  resourceName?: string;
  arn?: string;
  awsRegion?: string;
  status?: string;
  captureTime?: string;
  configuration: string;
  supplementaryConfiguration: Record<string, string>;
  history: {
    captureTime?: string;
    status?: string;
    configurationStateId?: string;
    configuration?: string;
  }[];
  consoleHref: string | null;
}

export interface ConfigRuleItem {
  name: string;
  arn: string;
  description: string;
  owner: string;
  sourceIdentifier: string;
  scopeResourceTypes: string[];
  inputParameters?: string;
  state: string;
  complianceType: string;
  nonCompliantCount: number;
}

export interface ComplianceEvaluationItem {
  resourceType: string;
  resourceId: string;
  complianceType: string;
  annotation?: string;
  resultRecordedTime?: string;
  orderingTimestamp?: string;
  consoleHref: string | null;
}

export interface ConfigRuleDetails extends ConfigRuleItem {
  evaluations: ComplianceEvaluationItem[];
}

export interface ConfigSqlResult {
  columns: string[];
  rows: Record<string, unknown>[];
  rawResults: string[];
}

export function buildConfigBucketPolicyStatements(bucketName: string): Record<string, unknown>[] {
  return [
    {
      Sid: "AWSConfigBucketPermissionsCheck",
      Effect: "Allow",
      Principal: { Service: "config.amazonaws.com" },
      Action: ["s3:GetBucketAcl", "s3:ListBucket"],
      Resource: `arn:aws:s3:::${bucketName}`,
    },
    {
      Sid: "AWSConfigBucketDelivery",
      Effect: "Allow",
      Principal: { Service: "config.amazonaws.com" },
      Action: "s3:PutObject",
      Resource: `arn:aws:s3:::${bucketName}/*`,
    },
  ];
}

export function complianceStatusIndicator(complianceType: string): {
  type: "success" | "error" | "pending" | "stopped" | "warning";
  label: string;
} {
  const s = (complianceType || "").toUpperCase();
  if (s === "COMPLIANT") return { type: "success", label: "Compliant" };
  if (s === "NON_COMPLIANT") return { type: "error", label: "Noncompliant" };
  if (s === "NOT_APPLICABLE") return { type: "stopped", label: "Not applicable" };
  if (s === "INSUFFICIENT_DATA") return { type: "pending", label: "Insufficient data" };
  return { type: "pending", label: complianceType || "Not evaluated" };
}

export function configSetupFormError(input: { s3BucketName: string }): string | null {
  const b = input.s3BucketName.trim();
  if (!b) return "Select or enter an S3 bucket name for AWS Config snapshots.";
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(b)) {
    return "S3 bucket name must be 3–63 lowercase letters, numbers, dots, or hyphens.";
  }
  return null;
}

export function configRuleFormError(input: {
  name: string;
  owner: "AWS" | "CUSTOM_LAMBDA";
  sourceIdentifier: string;
  inputParameters?: string;
}): string | null {
  const n = input.name.trim();
  if (!n) return "Enter a rule name.";
  if (n.length > 128 || !/^[A-Za-z0-9_-]+$/.test(n)) {
    return "Rule name may contain only letters, numbers, hyphens, and underscores (max 128 characters).";
  }
  if (!input.sourceIdentifier.trim()) {
    return input.owner === "AWS"
      ? "Select an AWS managed rule identifier."
      : "Select a Lambda function ARN for the custom rule.";
  }
  if (input.inputParameters?.trim()) {
    try {
      const parsed = JSON.parse(input.inputParameters);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return "Input parameters must be a JSON object.";
      }
    } catch {
      return "Input parameters must be valid JSON.";
    }
  }
  return null;
}
