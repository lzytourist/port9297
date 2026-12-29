/**
 * Pure helpers, Support Matrix catalog, Botocore doc/shape skeleton builders, Snapshot types/validators,
 * and Guided Labs definitions for Port9297 platform features. Safe in browser & server.
 */

export interface CuratedConsoleEntry {
  serviceId: string;
  botocoreId: string;
  name: string;
  category: string;
  href: string;
  highlights: string;
}

export const CURATED_CONSOLES: CuratedConsoleEntry[] = [
  { serviceId: "s3", botocoreId: "s3", name: "Amazon S3", category: "Storage", href: "/s3", highlights: "Buckets, objects, folders, versioning, encryption, lifecycle, policies" },
  { serviceId: "ec2", botocoreId: "ec2", name: "Amazon EC2", category: "Compute", href: "/ec2", highlights: "Instances, launch templates, AMIs, security groups, key pairs" },
  { serviceId: "ec2Autoscaling", botocoreId: "autoscaling", name: "EC2 Auto Scaling", category: "Compute", href: "/ec2/auto-scaling", highlights: "ASGs, scaling policies, instance refresh, target group attachment" },
  { serviceId: "lambda", botocoreId: "lambda", name: "AWS Lambda", category: "Compute", href: "/lambda", highlights: "Functions, inline editor, ZIP deploy, live test invoke, layers, aliases" },
  { serviceId: "ecr", botocoreId: "ecr", name: "Amazon ECR", category: "Containers", href: "/ecr", highlights: "Private repositories, OCI image push from UI, lifecycle & repo policies" },
  { serviceId: "ecs", botocoreId: "ecs", name: "Amazon ECS", category: "Containers", href: "/ecs", highlights: "Fargate clusters, task definitions, ALB-backed services, standalone tasks" },
  { serviceId: "elbv2", botocoreId: "elbv2", name: "Elastic Load Balancing", category: "Networking & Content Delivery", href: "/ec2/load-balancers", highlights: "ALB/NLB, live local HTTP listeners, routing rules, target health" },
  { serviceId: "ec2", botocoreId: "vpc", name: "Amazon VPC", category: "Networking & Content Delivery", href: "/vpc", highlights: "VPCs, subnets, route tables, IGW, NAT gateways, Elastic IPs" },
  { serviceId: "route53", botocoreId: "route53", name: "Amazon Route 53", category: "Networking & Content Delivery", href: "/route53", highlights: "Public/private hosted zones, DNS routing policies, TestDNSAnswer, health checks" },
  { serviceId: "cloudfront", botocoreId: "cloudfront", name: "Amazon CloudFront", category: "Networking & Content Delivery", href: "/cloudfront", highlights: "Live local HTTP edge, S3 OAC, CloudFront Functions, invalidations" },
  { serviceId: "rds", botocoreId: "rds", name: "Amazon Aurora & RDS", category: "Database", href: "/rds", highlights: "Aurora Serverless v2, RDS instances, live SQL Query Editor, snapshots" },
  { serviceId: "dynamodb", botocoreId: "dynamodb", name: "Amazon DynamoDB", category: "Database", href: "/dynamodb", highlights: "Tables, scan/query items, PartiQL editor, backups, S3 import/export" },
  { serviceId: "elasticache", botocoreId: "elasticache", name: "Amazon ElastiCache", category: "Database", href: "/elasticache", highlights: "Valkey, Redis OSS, Serverless & Memcached + live RESP2 Command Runner" },
  { serviceId: "athena", botocoreId: "athena", name: "Amazon Athena", category: "Analytics", href: "/athena", highlights: "Live S3 SQL Query Editor, workgroups, saved queries, prepared statements" },
  { serviceId: "glue", botocoreId: "glue", name: "AWS Glue", category: "Analytics", href: "/glue", highlights: "Data Catalog databases, CSV/JSON/Parquet tables, partitions, crawlers, ETL jobs" },
  { serviceId: "kinesis", botocoreId: "kinesis", name: "Kinesis Data Streams", category: "Analytics", href: "/kinesis", highlights: "Streams, Data Viewer, resharding, retention, Enhanced Fan-Out" },
  { serviceId: "firehose", botocoreId: "firehose", name: "Amazon Data Firehose", category: "Analytics", href: "/firehose", highlights: "Direct PUT & Kinesis-sourced S3 delivery streams with Lambda transform" },
  { serviceId: "iam", botocoreId: "iam", name: "AWS IAM", category: "Security, Identity & Compliance", href: "/iam", highlights: "Users, groups, roles, policies, access keys" },
  { serviceId: "kms", botocoreId: "kms", name: "AWS KMS", category: "Security, Identity & Compliance", href: "/kms/keys", highlights: "Customer & AWS managed keys, aliases, rotation, key policies" },
  { serviceId: "secretsmanager", botocoreId: "secretsmanager", name: "Secrets Manager", category: "Security, Identity & Compliance", href: "/secretsmanager", highlights: "Create, inspect, rotate, delete, and restore secrets" },
  { serviceId: "acm", botocoreId: "acm", name: "Certificate Manager (ACM)", category: "Security, Identity & Compliance", href: "/acm", highlights: "DNS-validated TLS certs with 1-click Route 53 CNAMEs & local RSA-2048 PEMs" },
  { serviceId: "cognito", botocoreId: "cognito-idp", name: "Amazon Cognito User Pools", category: "Security, Identity & Compliance", href: "/cognito/user-pools", highlights: "User pools, app clients, users, groups, live InitiateAuth JWT decoder" },
  { serviceId: "cognitoIdentity", botocoreId: "cognito-identity", name: "Amazon Cognito Identity Pools", category: "Security, Identity & Compliance", href: "/cognito/identity-pools", highlights: "Identity pools with guest & authenticated AWS credential exchange" },
  { serviceId: "sesv2", botocoreId: "sesv2", name: "Simple Email Service (SES)", category: "Customer Engagement", href: "/ses", highlights: "Sandbox exit, Route 53 Easy DKIM, live MIME template renderer, test email" },
  { serviceId: "apigatewayv2", botocoreId: "apigatewayv2", name: "API Gateway (HTTP APIs)", category: "Application Integration", href: "/apigateway", highlights: "HTTP APIs v2, routes, Lambda integrations, stages, deployments" },
  { serviceId: "sfn", botocoreId: "stepfunctions", name: "AWS Step Functions", category: "Application Integration", href: "/stepfunctions/state-machines", highlights: "State machines, executions, history, versions & aliases" },
  { serviceId: "sns", botocoreId: "sns", name: "Amazon SNS", category: "Application Integration", href: "/sns", highlights: "Topics, subscriptions, fan-out publishing" },
  { serviceId: "sqs", botocoreId: "sqs", name: "Amazon SQS", category: "Application Integration", href: "/sqs", highlights: "Standard & FIFO queues, DLQs, send/poll/purge messages" },
  { serviceId: "events", botocoreId: "events", name: "Amazon EventBridge", category: "Application Integration", href: "/events/buses", highlights: "Event buses, rules, targets, archives, replays, test patterns" },
  { serviceId: "scheduler", botocoreId: "scheduler", name: "EventBridge Scheduler", category: "Application Integration", href: "/events/schedules", highlights: "Schedule groups & live one-time/rate/cron delivery to targets" },
  { serviceId: "pipes", botocoreId: "pipes", name: "EventBridge Pipes", category: "Application Integration", href: "/events/pipes", highlights: "Live SQS/Kinesis/DynamoDB source pipes with filtering & Lambda enrichment" },
  { serviceId: "cloudformation", botocoreId: "cloudformation", name: "AWS CloudFormation", category: "Management & Governance", href: "/cloudformation", highlights: "Stacks, change sets, drift detection, exports, cross-console links" },
  { serviceId: "cloudwatch", botocoreId: "cloudwatch", name: "Amazon CloudWatch", category: "Management & Governance", href: "/cloudwatch/dashboards", highlights: "Dashboards, metrics, alarms, mute rules, metric streams" },
  { serviceId: "logs", botocoreId: "logs", name: "CloudWatch Logs", category: "Management & Governance", href: "/logs/groups", highlights: "Log groups/streams, Logs Insights, Live Tail, Contributor Insights" },
  { serviceId: "ssm", botocoreId: "ssm", name: "SSM Parameter Store", category: "Management & Governance", href: "/ssm", highlights: "String, StringList, and SecureString parameters" },
  { serviceId: "cloudtrail", botocoreId: "cloudtrail", name: "AWS CloudTrail", category: "Management & Governance", href: "/cloudtrail", highlights: "Live Event History, S3 .json.gz trail logs viewer, event data stores" },
  { serviceId: "config", botocoreId: "config", name: "AWS Config", category: "Management & Governance", href: "/config", highlights: "Resource inventory, live managed & custom compliance rules, SQL queries" },
];

export function curatedConsoleForService(botocoreId: string): CuratedConsoleEntry | undefined {
  const norm = botocoreId.trim().toLowerCase();
  if (norm === "states") return CURATED_CONSOLES.find((c) => c.botocoreId === "stepfunctions");
  if (norm === "configservice") return CURATED_CONSOLES.find((c) => c.botocoreId === "config");
  if (norm === "s3api") return CURATED_CONSOLES.find((c) => c.botocoreId === "s3");
  return CURATED_CONSOLES.find((c) => c.botocoreId === norm || c.serviceId.toLowerCase() === norm);
}

// ---------- Botocore Docs & Input Skeleton Builder ----------

export interface BotocoreShape {
  type?: string;
  documentation?: string;
  required?: string[];
  members?: Record<string, { shape: string; documentation?: string }>;
  member?: { shape: string };
  key?: { shape: string };
  value?: { shape: string };
  enum?: string[];
}

export function stripAwsDocHtml(html?: string, maxLength = 1200): string {
  if (!html) return "";
  const text = html
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

export function buildShapeSkeleton(
  shapes: Record<string, BotocoreShape>,
  shapeName?: string,
  options: { requiredOnly?: boolean; maxDepth?: number } = {},
  depth = 0,
  visited = new Set<string>(),
): unknown {
  if (!shapeName) return {};
  const shape = shapes[shapeName];
  if (!shape) return {};
  const maxDepth = options.maxDepth ?? 3;

  switch (shape.type) {
    case "structure": {
      if (depth >= maxDepth || visited.has(shapeName)) return {};
      const nextVisited = new Set(visited);
      nextVisited.add(shapeName);
      const reqSet = new Set(shape.required ?? []);
      const out: Record<string, unknown> = {};
      const entries = Object.entries(shape.members ?? {});
      const selected = options.requiredOnly
        ? entries.filter(([k]) => reqSet.has(k))
        : entries.slice(0, 12);
      for (const [key, ref] of selected) {
        out[key] = buildShapeSkeleton(shapes, ref.shape, options, depth + 1, nextVisited);
      }
      return out;
    }
    case "list": {
      if (depth >= maxDepth || !shape.member?.shape) return [];
      return [buildShapeSkeleton(shapes, shape.member.shape, options, depth + 1, visited)];
    }
    case "map": {
      if (depth >= maxDepth || !shape.value?.shape) return {};
      return { key: buildShapeSkeleton(shapes, shape.value.shape, options, depth + 1, visited) };
    }
    case "boolean":
      return false;
    case "integer":
    case "long":
      return 0;
    case "float":
    case "double":
      return 0.0;
    case "timestamp":
      return new Date().toISOString();
    case "blob":
      return "base64-data";
    case "string":
    default:
      return shape.enum?.[0] ?? "";
  }
}

// ---------- State Snapshots ----------

export const SNAPSHOT_SECTIONS = [
  "iam",
  "s3",
  "dynamodb",
  "ssm",
  "secrets",
  "sqs",
  "sns",
  "lambda",
  "events",
  "route53",
] as const;

export type SnapshotSection = (typeof SNAPSHOT_SECTIONS)[number];

export const SNAPSHOT_SECTION_LABELS: Record<SnapshotSection, string> = {
  iam: "IAM roles & inline policies",
  s3: "S3 buckets & objects (≤ 2 MB)",
  dynamodb: "DynamoDB tables & items",
  ssm: "SSM Parameter Store parameters",
  secrets: "Secrets Manager secrets",
  sqs: "SQS queues",
  sns: "SNS topics",
  lambda: "Lambda functions & ZIP code",
  events: "EventBridge custom buses & rules",
  route53: "Route 53 hosted zones & DNS records",
};

export interface SnapshotBundle {
  format: "port9297-snapshot";
  version: 1;
  name: string;
  description?: string;
  createdAt: string;
  sourceRegion: string;
  counts: Record<string, number>;
  data: {
    iamRoles?: {
      name: string;
      description?: string;
      assumeRolePolicyDocument: string;
      inlinePolicies: { name: string; document: string }[];
    }[];
    s3Buckets?: {
      name: string;
      versioning?: string;
      objects: { key: string; contentType?: string; bodyBase64: string }[];
    }[];
    dynamoTables?: {
      name: string;
      attributeDefinitions: { AttributeName: string; AttributeType: string }[];
      keySchema: { AttributeName: string; KeyType: string }[];
      billingMode: "PAY_PER_REQUEST" | "PROVISIONED";
      items: Record<string, unknown>[];
    }[];
    ssmParameters?: {
      name: string;
      type: "String" | "StringList" | "SecureString";
      value: string;
      description?: string;
    }[];
    secrets?: {
      name: string;
      description?: string;
      secretString?: string;
      secretBinaryBase64?: string;
    }[];
    sqsQueues?: {
      name: string;
      attributes: Record<string, string>;
    }[];
    snsTopics?: {
      name: string;
      displayName?: string;
    }[];
    lambdaFunctions?: {
      name: string;
      runtime: string;
      handler: string;
      role: string;
      description?: string;
      timeout?: number;
      memorySize?: number;
      environment?: Record<string, string>;
      zipBase64: string;
    }[];
    eventBuses?: { name: string }[];
    eventRules?: {
      bus: string;
      name: string;
      description?: string;
      state: "ENABLED" | "DISABLED";
      eventPattern?: string;
      scheduleExpression?: string;
      targets: { id: string; arn: string; roleArn?: string; input?: string }[];
    }[];
    hostedZones?: {
      name: string;
      comment?: string;
      records: { name: string; type: string; ttl: number; values: string[] }[];
    }[];
  };
}

export interface SnapshotSummaryItem {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  sizeBytes: number;
  counts: Record<string, number>;
  totalResources: number;
}

export interface SnapshotImportReport {
  created: number;
  skipped: number;
  errors: string[];
  perSection: { section: string; created: number; skipped: number; errors: number }[];
}

export function validateSnapshotBundle(raw: unknown): string | null {
  if (!raw || typeof raw !== "object") return "Snapshot must be a JSON object.";
  const b = raw as Partial<SnapshotBundle>;
  if (b.format !== "port9297-snapshot") {
    return 'Invalid snapshot format (expected format: "port9297-snapshot").';
  }
  if (b.version !== 1) return "Unsupported snapshot version (expected version: 1).";
  if (!b.name || typeof b.name !== "string") return "Snapshot is missing a name.";
  if (!b.data || typeof b.data !== "object") return "Snapshot is missing its data payload.";
  return null;
}

// ---------- Guided Labs ----------

export interface LabStepDef {
  id: string;
  title: string;
  conceptTitle: string;
  conceptExplanation: string;
  instructions: string;
  consoleHref: string;
  consoleLabel: string;
  cliHint: string;
}

export interface GuidedLabDef {
  id: string;
  title: string;
  difficulty: "Beginner" | "Intermediate";
  estimatedMinutes: number;
  services: string[];
  summary: string;
  steps: LabStepDef[];
}

export interface LabStepStatus {
  id: string;
  passed: boolean;
  detail: string;
}

export interface LabVerificationResult {
  labId: string;
  completed: boolean;
  passedCount: number;
  totalCount: number;
  steps: LabStepStatus[];
}

export const GUIDED_LABS: GuidedLabDef[] = [
  {
    id: "s3-cloudfront-cdn",
    title: "Static Website on S3 + CloudFront CDN",
    difficulty: "Beginner",
    estimatedMinutes: 8,
    services: ["S3", "CloudFront"],
    summary: "Host an HTML page in Amazon S3 and serve it globally through a live local CloudFront HTTP edge distribution.",
    steps: [
      {
        id: "bucket",
        title: "Create S3 bucket lab-site-bucket",
        conceptTitle: "S3 Buckets as Origins",
        conceptExplanation:
          "An S3 bucket holds static assets (HTML, CSS, JS, images). CloudFront pulls objects from the bucket and caches them at the edge.",
        instructions: "Open the S3 console and create a bucket named lab-site-bucket.",
        consoleHref: "/s3/create",
        consoleLabel: "Create S3 bucket",
        cliHint: "aws s3api create-bucket --bucket lab-site-bucket",
      },
      {
        id: "index-html",
        title: "Upload index.html to lab-site-bucket",
        conceptTitle: "Default Root Object",
        conceptExplanation:
          "Uploading index.html at the bucket root lets CloudFront serve it automatically when visitors request '/'.",
        instructions: "Open lab-site-bucket and upload a file named index.html (any HTML content works).",
        consoleHref: "/s3/buckets/lab-site-bucket",
        consoleLabel: "Open lab-site-bucket",
        cliHint: "echo '<h1>Hello Port9297</h1>' > index.html && aws s3api put-object --bucket lab-site-bucket --key index.html --body index.html",
      },
      {
        id: "distribution",
        title: "Create a CloudFront distribution for lab-site-bucket",
        conceptTitle: "Origin Access Control (OAC)",
        conceptExplanation:
          "CloudFront signs requests to S3 using Origin Access Control (OAC) so your bucket stays private while the CDN serves visitors.",
        instructions: "Open CloudFront Distributions, create a distribution choosing lab-site-bucket as the S3 origin, and test its local HTTP URL.",
        consoleHref: "/cloudfront/distributions",
        consoleLabel: "Open CloudFront Distributions",
        cliHint: "Use the CloudFront Distributions wizard to attach S3 origin lab-site-bucket with automatic OAC.",
      },
    ],
  },
  {
    id: "sns-sqs-fanout",
    title: "Fan-Out Messaging with SNS & SQS",
    difficulty: "Beginner",
    estimatedMinutes: 10,
    services: ["SNS", "SQS"],
    summary: "Decouple producers from multiple independent consumers by publishing once to an SNS topic that fans out to two SQS queues.",
    steps: [
      {
        id: "topic",
        title: "Create SNS topic lab-orders-topic",
        conceptTitle: "Pub/Sub Topics",
        conceptExplanation:
          "Amazon SNS topics let publishers send a single message without knowing how many downstream subscribers will process it.",
        instructions: "Open SNS and create a Standard topic named lab-orders-topic.",
        consoleHref: "/sns/create-topic",
        consoleLabel: "Create SNS topic",
        cliHint: "aws sns create-topic --name lab-orders-topic",
      },
      {
        id: "queues",
        title: "Create SQS queues lab-billing-queue and lab-shipping-queue",
        conceptTitle: "Durable Consumer Buffers",
        conceptExplanation:
          "Giving each microservice its own SQS queue isolates retries, backpressure, and scaling between billing and shipping.",
        instructions: "Open SQS and create two Standard queues named lab-billing-queue and lab-shipping-queue.",
        consoleHref: "/sqs/create",
        consoleLabel: "Create SQS queue",
        cliHint: "aws sqs create-queue --queue-name lab-billing-queue && aws sqs create-queue --queue-name lab-shipping-queue",
      },
      {
        id: "subscriptions",
        title: "Subscribe both SQS queues to lab-orders-topic",
        conceptTitle: "SNS-to-SQS Fan-Out",
        conceptExplanation:
          "When a message is published to lab-orders-topic, SNS delivers an independent copy into every subscribed SQS queue.",
        instructions: "Open SNS Subscriptions (or each queue's Subscribe to SNS topic action) and subscribe both lab-billing-queue and lab-shipping-queue to lab-orders-topic.",
        consoleHref: "/sns/create-subscription",
        consoleLabel: "Create SNS subscription",
        cliHint: "aws sns subscribe --topic-arn arn:aws:sns:us-east-1:000000000000:lab-orders-topic --protocol sqs --notification-endpoint arn:aws:sqs:us-east-1:000000000000:lab-billing-queue",
      },
    ],
  },
  {
    id: "serverless-http-api",
    title: "Serverless HTTP API: API Gateway → Lambda → DynamoDB",
    difficulty: "Intermediate",
    estimatedMinutes: 12,
    services: ["DynamoDB", "Lambda", "API Gateway"],
    summary: "Assemble the classic AWS serverless backend: a DynamoDB table, a Lambda function, and an HTTP API Gateway endpoint.",
    steps: [
      {
        id: "table",
        title: "Create DynamoDB table LabTasks (partition key: id)",
        conceptTitle: "Partition Key & On-Demand Billing",
        conceptExplanation:
          "DynamoDB partitions items by hashing the partition key (id). On-demand mode scales capacity automatically for spiky serverless traffic.",
        instructions: "Open DynamoDB and create a table named LabTasks with String partition key id.",
        consoleHref: "/dynamodb/create",
        consoleLabel: "Create DynamoDB table",
        cliHint: "aws dynamodb create-table --table-name LabTasks --attribute-definitions AttributeName=id,AttributeType=S --key-schema AttributeName=id,KeyType=HASH --billing-mode PAY_PER_REQUEST",
      },
      {
        id: "function",
        title: "Create Lambda function lab-tasks-fn",
        conceptTitle: "Serverless Compute & Execution Roles",
        conceptExplanation:
          "Lambda runs your handler code on demand in response to HTTP events without managing servers.",
        instructions: "Open Lambda and create a Node.js 22 function named lab-tasks-fn.",
        consoleHref: "/lambda/create",
        consoleLabel: "Create Lambda function",
        cliHint: "Create lab-tasks-fn from the Lambda console wizard (auto-creates an execution role).",
      },
      {
        id: "api",
        title: "Create HTTP API lab-tasks-api in API Gateway",
        conceptTitle: "HTTP API v2 Routes & Integrations",
        conceptExplanation:
          "API Gateway HTTP APIs map HTTP methods and paths (such as GET /tasks) directly to Lambda proxy integrations.",
        instructions: "Open API Gateway and create an HTTP API named lab-tasks-api.",
        consoleHref: "/apigateway/create",
        consoleLabel: "Create HTTP API",
        cliHint: "aws apigatewayv2 create-api --name lab-tasks-api --protocol-type HTTP",
      },
    ],
  },
  {
    id: "eventbridge-pipes-enrichment",
    title: "Event-Driven Pipeline with EventBridge Pipes & Lambda Enrichment",
    difficulty: "Intermediate",
    estimatedMinutes: 12,
    services: ["SQS", "Lambda", "EventBridge Pipes"],
    summary: "Wire a live point-to-point EventBridge Pipe that polls SQS, enriches records with a Lambda function, and delivers to a target queue.",
    steps: [
      {
        id: "queues",
        title: "Create SQS queues lab-raw-events and lab-enriched-events",
        conceptTitle: "Pipe Sources & Targets",
        conceptExplanation:
          "EventBridge Pipes eliminates custom polling boilerplate by connecting streaming or queued sources directly to downstream targets.",
        instructions: "Create two SQS queues: lab-raw-events (source) and lab-enriched-events (target).",
        consoleHref: "/sqs/create",
        consoleLabel: "Create SQS queues",
        cliHint: "aws sqs create-queue --queue-name lab-raw-events && aws sqs create-queue --queue-name lab-enriched-events",
      },
      {
        id: "enricher",
        title: "Create enrichment Lambda function lab-enricher",
        conceptTitle: "Pipe Enrichment Stage",
        conceptExplanation:
          "Before delivery, Pipes invokes your enrichment Lambda with the batch of records so you can transform, normalize, or augment payloads.",
        instructions: "Create a Node.js 22 Lambda function named lab-enricher.",
        consoleHref: "/lambda/create",
        consoleLabel: "Create Lambda function",
        cliHint: "Create lab-enricher from the Lambda console.",
      },
      {
        id: "pipe",
        title: "Create EventBridge Pipe lab-enrichment-pipe",
        conceptTitle: "End-to-End Pipe Execution",
        conceptExplanation:
          "Once RUNNING, any message sent to lab-raw-events is automatically enriched by lab-enricher and delivered to lab-enriched-events.",
        instructions: "Open EventBridge Pipes and create lab-enrichment-pipe with source lab-raw-events, enrichment lab-enricher, and target lab-enriched-events.",
        consoleHref: "/events/pipes",
        consoleLabel: "Open EventBridge Pipes",
        cliHint: "Create lab-enrichment-pipe on /events/pipes (Port9297 auto-creates the IAM execution role).",
      },
    ],
  },
  {
    id: "datalake-athena-sql",
    title: "Serverless Data Lake Analytics with S3, Glue & Athena",
    difficulty: "Intermediate",
    estimatedMinutes: 8,
    services: ["S3", "AWS Glue", "Amazon Athena"],
    summary: "Catalog S3 CSV & JSON files in AWS Glue Data Catalog and execute live SQL analytics in Amazon Athena.",
    steps: [
      {
        id: "catalog-table",
        title: "Register external S3 table orders in AWS Glue Data Catalog",
        conceptTitle: "Schema-on-Read & SerDe",
        conceptExplanation:
          "Glue tables describe the columns, S3 prefix, and SerDe (CSV/JSON/Parquet) so Athena can query raw S3 files without loading them into a database.",
        instructions: "Open AWS Glue (or Athena Query Editor) and click 'Load sample data lake' — or manually register an external S3 table named orders.",
        consoleHref: "/glue/tables",
        consoleLabel: "Open Glue Tables",
        cliHint: "Click 'Load sample data lake' in /athena or /glue to seed S3 CSV/JSON data and catalog sample_lake.orders.",
      },
      {
        id: "athena-query",
        title: "Run a live SQL SELECT query in Amazon Athena",
        conceptTitle: "Serverless SQL over S3",
        conceptExplanation:
          "Athena scans only the S3 objects referenced by your table, returns tabular rows, and writes a durable .csv result file to S3.",
        instructions: "Open Amazon Athena Query Editor, select database sample_lake, and run a SELECT query against orders.",
        consoleHref: "/athena",
        consoleLabel: "Open Athena Query Editor",
        cliHint: "SELECT customer, COUNT(*) AS cnt, SUM(amount) AS total FROM orders GROUP BY customer",
      },
    ],
  },
];
