/** Lambda details shared by the pages and the API routes. */

/** Runtimes AWS Emulator can run (checked against v1.0.961: Node.js and Python only). */
export const RUNTIMES = [
  { id: "nodejs24.x", label: "Node.js 24.x" },
  { id: "nodejs22.x", label: "Node.js 22.x" },
  { id: "nodejs20.x", label: "Node.js 20.x" },
  { id: "python3.14", label: "Python 3.14" },
  { id: "python3.13", label: "Python 3.13" },
  { id: "python3.12", label: "Python 3.12" },
  { id: "python3.11", label: "Python 3.11" },
] as const;

export type RuntimeId = (typeof RUNTIMES)[number]["id"];

export function isRuntime(value: unknown): value is RuntimeId {
  return RUNTIMES.some((r) => r.id === value);
}

/** Starter code for a new function: file name, contents and handler setting. */
export function starterCode(runtime: RuntimeId): { file: string; code: string; handler: string } {
  if (runtime.startsWith("python")) {
    return {
      file: "lambda_function.py",
      handler: "lambda_function.lambda_handler",
      code: [
        "import json",
        "",
        "",
        "def lambda_handler(event, context):",
        "    # Anything you print shows up in the function logs.",
        '    print("Received event:", json.dumps(event))',
        "    return {",
        '        "statusCode": 200,',
        '        "body": json.dumps({"message": "Hello from Lambda!", "input": event}),',
        "    }",
        "",
      ].join("\n"),
    };
  }
  return {
    file: "index.mjs",
    handler: "index.handler",
    code: [
      "export const handler = async (event) => {",
      "  // Anything you log shows up in the function logs.",
      '  console.log("Received event:", JSON.stringify(event));',
      "  return {",
      "    statusCode: 200,",
      '    body: JSON.stringify({ message: "Hello from Lambda!", input: event }),',
      "  };",
      "};",
      "",
    ].join("\n"),
  };
}

/** Lambda function names: letters, numbers, hyphens and underscores, up to 64 characters. */
export function functionNameError(name: string): string | null {
  if (!name) return "Enter a function name.";
  if (name.length > 64) return "Function names can be at most 64 characters long.";
  if (!/^[A-Za-z0-9_-]+$/.test(name)) return "Use only letters, numbers, hyphens (-) and underscores (_).";
  return null;
}

/** Environment variable keys: a letter, then at least one letter, number or underscore. */
export function envKeyError(key: string): string | null {
  if (!/^[A-Za-z][A-Za-z0-9_]+$/.test(key)) {
    return "Keys start with a letter, are at least 2 characters long and use only letters, numbers and underscores.";
  }
  return null;
}

/** Environment variables together can be at most 4 KB. */
export function environmentError(vars: { key: string; value: string }[]): string | null {
  for (const v of vars) {
    const e = envKeyError(v.key);
    if (e) return v.key ? `${v.key}: ${e}` : "Enter a key for every environment variable.";
  }
  if (new Set(vars.map((v) => v.key)).size !== vars.length) return "Each key can be used only once.";
  const size = vars.reduce((n, v) => n + new TextEncoder().encode(v.key + v.value).length, 0);
  if (size > 4096) return "Environment variables can be at most 4 KB in total.";
  return null;
}

export interface TagPair {
  key: string;
  value: string;
}

/** Lambda tags: up to 50, keys up to 128 characters, values up to 256. */
export function lambdaTagsError(tags: TagPair[]): string | null {
  if (tags.length > 50) return "You can add up to 50 tags.";
  for (const t of tags) {
    if (!t.key) return "Enter a key for every tag.";
    if (t.key.length > 128) return "Tag keys can be at most 128 characters.";
    if (t.value.length > 256) return "Tag values can be at most 256 characters.";
    if (t.key.toLowerCase().startsWith("aws:")) return 'Tag keys can\'t start with "aws:".';
  }
  if (new Set(tags.map((t) => t.key)).size !== tags.length) return "Each tag key can be used only once.";
  return null;
}

/** Limits on the General configuration page. */
export const LIMITS = {
  memory: { min: 128, max: 10240 },
  ephemeral: { min: 512, max: 10240 },
  timeout: { min: 1, max: 900 },
} as const;

export function generalError(g: { description: string; memory: number; ephemeral: number; timeout: number }): string | null {
  if (g.description.length > 256) return "Descriptions can be at most 256 characters.";
  if (!Number.isInteger(g.memory) || g.memory < LIMITS.memory.min || g.memory > LIMITS.memory.max) {
    return "Memory must be a whole number of MB from 128 to 10240.";
  }
  if (!Number.isInteger(g.ephemeral) || g.ephemeral < LIMITS.ephemeral.min || g.ephemeral > LIMITS.ephemeral.max) {
    return "Ephemeral storage must be a whole number of MB from 512 to 10240.";
  }
  if (!Number.isInteger(g.timeout) || g.timeout < LIMITS.timeout.min || g.timeout > LIMITS.timeout.max) {
    return "Timeout must be from 1 second to 15 minutes.";
  }
  return null;
}

/** Alias names: letters, numbers, hyphens and underscores, not only digits. */
export function aliasNameError(name: string): string | null {
  if (!name) return "Enter an alias name.";
  if (name.length > 128) return "Alias names can be at most 128 characters.";
  if (!/^[A-Za-z0-9_-]+$/.test(name)) return "Use only letters, numbers, hyphens (-) and underscores (_).";
  if (/^\d+$/.test(name)) return "Alias names can't be only numbers.";
  return null;
}

/** Statement IDs on the resource-based policy. */
export function statementIdError(sid: string): string | null {
  if (!sid) return "Enter a statement ID.";
  if (sid.length > 100) return "Statement IDs can be at most 100 characters.";
  if (!/^[A-Za-z0-9_-]+$/.test(sid)) return "Use only letters, numbers, hyphens (-) and underscores (_).";
  return null;
}

export function layerNameError(name: string): string | null {
  if (!name) return "Enter a layer name.";
  if (name.length > 64) return "Layer names can be at most 64 characters long.";
  if (!/^[A-Za-z0-9_-]+$/.test(name)) return "Use only letters, numbers, hyphens (-) and underscores (_).";
  return null;
}

// ---------- Shapes shared by the API routes and the pages ----------

/** A function, or a published version of it, as the console API returns it. */
export interface FunctionConfig {
  name: string;
  arn: string;
  version: string;
  description: string;
  runtime?: string;
  handler?: string;
  architecture: "x86_64" | "arm64";
  memorySize: number;
  timeout: number;
  ephemeralStorage: number;
  role: string;
  environment: Record<string, string>;
  layers: { arn: string; codeSize?: number }[];
  state?: string;
  stateReason?: string;
  lastUpdateStatus?: string;
  lastModified?: string;
  codeSize: number;
  codeSha256?: string;
  packageType: string;
  logging: { format: "Text" | "JSON"; applicationLevel?: string; systemLevel?: string; group: string };
}

/** A row of the Functions list. */
export interface FunctionSummary {
  name: string;
  arn: string;
  description: string;
  packageType: string;
  runtime?: string;
  lastModified?: string;
}

export interface FunctionUrl {
  url: string;
  authType: "AWS_IAM" | "NONE";
  invokeMode: "BUFFERED" | "RESPONSE_STREAM";
  cors: Cors | null;
}

export interface Cors {
  allowOrigins: string[];
  allowMethods: string[];
  allowHeaders: string[];
  exposeHeaders: string[];
  allowCredentials: boolean;
  maxAge?: number;
}

export interface PolicyStatement {
  sid: string;
  effect: string;
  principal: string;
  action: string;
  conditions: string;
  /** The statement as JSON, for "View policy". */
  json: unknown;
}

export interface Trigger {
  /** The event source mapping's UUID, or `s3:<bucket>:<notification id>`. */
  id: string;
  source: "S3" | "SQS" | "DynamoDB" | "Kinesis" | "Other";
  arn: string;
  /** Name shown in the overview, like the bucket or queue name. */
  name: string;
  state: string;
  details: { label: string; value: string }[];
}

export interface Destination {
  condition: "OnSuccess" | "OnFailure";
  arn: string;
}

export interface AsyncConfig {
  maximumEventAgeSeconds: number;
  retryAttempts: number;
  destinations: Destination[];
}

export interface Alias {
  name: string;
  arn: string;
  version: string;
  description: string;
  /** Weighted alias: the other version and the share of traffic (0–1) it gets. */
  additional?: { version: string; weight: number };
}

export interface Version {
  version: string;
  arn: string;
  description: string;
  lastModified?: string;
  codeSha256?: string;
}

export interface ProvisionedConfig {
  qualifier: string;
  requested: number;
  allocated: number;
  available: number;
  status: string;
  statusReason?: string;
}

/** Everything the Configuration tab and the Function overview show. */
export interface FunctionSettings {
  tags: TagPair[];
  url: FunctionUrl | null;
  reservedConcurrency: number | null;
  unreservedAccountConcurrency: number;
  provisioned: ProvisionedConfig[];
  policy: PolicyStatement[];
  triggers: Trigger[];
  async: AsyncConfig | null;
  recursiveLoop: "Allow" | "Terminate";
}

export interface CodeFile {
  path: string;
  /** Text content, or null for binary or very large files (shown but not editable). */
  content: string | null;
  size: number;
}

export interface FunctionDetails {
  config: FunctionConfig;
  files: CodeFile[];
  codeError?: string;
}

export interface InvokeSummary {
  requestId?: string;
  initDuration?: string;
  duration?: string;
  billedDuration?: string;
  memorySize?: string;
  maxMemoryUsed?: string;
}

export interface InvokeResult {
  statusCode?: number;
  functionError?: string;
  executedVersion?: string;
  /** The function's response, as text (usually JSON). */
  response: string;
  /** The last 4 KB of the function's log output. */
  logs: string;
  requestId?: string;
  summary: InvokeSummary;
}

/**
 * The REPORT line Lambda writes after each invocation, from text logs, or the
 * platform.report record from JSON logs.
 */
export function parseReport(logs: string): InvokeSummary {
  const text = logs.split("\n").find((l) => l.startsWith("REPORT "));
  if (text) {
    const field = (name: string) => text.match(new RegExp(`${name}: ([^\\t]+)`))?.[1]?.trim();
    return {
      requestId: field("RequestId"),
      initDuration: field("Init Duration"),
      duration: field("Duration"),
      billedDuration: field("Billed Duration"),
      memorySize: field("Memory Size"),
      maxMemoryUsed: field("Max Memory Used"),
    };
  }
  for (const line of logs.split("\n")) {
    try {
      const record = JSON.parse(line) as { type?: string; record?: { requestId?: string; metrics?: Record<string, number> } };
      if (record.type !== "platform.report") continue;
      const m = record.record?.metrics ?? {};
      return {
        requestId: record.record?.requestId,
        initDuration: m.initDurationMs !== undefined ? `${m.initDurationMs} ms` : undefined,
        duration: m.durationMs !== undefined ? `${m.durationMs} ms` : undefined,
        billedDuration: m.billedDurationMs !== undefined ? `${m.billedDurationMs} ms` : undefined,
        memorySize: m.memorySizeMB !== undefined ? `${m.memorySizeMB} MB` : undefined,
        maxMemoryUsed: m.maxMemoryUsedMB !== undefined ? `${m.maxMemoryUsedMB} MB` : undefined,
      };
    } catch {
      // Not JSON: an ordinary log line.
    }
  }
  return {};
}

export const functionHref = (name: string, tab?: string, qualifier?: string) => {
  const q = new URLSearchParams();
  if (tab) q.set("tab", tab);
  if (qualifier) q.set("qualifier", qualifier);
  const s = q.toString();
  return `/lambda/functions/${name}${s ? `?${s}` : ""}`;
};

export const roleNameOf = (arn: string) => arn.split("/").pop() ?? arn;

/** "arn:aws:sqs:us-east-1:000000000000:my-queue" → "my-queue"; tables from stream ARNs. */
export function resourceNameOf(arn: string): string {
  const table = arn.match(/:table\/([^/]+)/);
  if (table) return table[1];
  if (arn.startsWith("arn:aws:s3:::")) return arn.slice("arn:aws:s3:::".length);
  return arn.split(/[:/]/).pop() ?? arn;
}

export function runtimeLabel(id?: string): string {
  return RUNTIMES.find((r) => r.id === id)?.label ?? id ?? "-";
}

/** Seconds as the console shows timeouts: "3 sec", "1 min 30 sec". */
export function durationLabel(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (!m) return `${s} sec`;
  if (!s) return `${m} min`;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h} hr ${m % 60} min ${s} sec`;
  }
  return `${m} min ${s} sec`;
}

/** S3 event types the Add trigger page offers. */
export const S3_EVENT_TYPES = [
  { value: "s3:ObjectCreated:*", label: "All object create events" },
  { value: "s3:ObjectCreated:Put", label: "PUT" },
  { value: "s3:ObjectCreated:Post", label: "POST" },
  { value: "s3:ObjectCreated:Copy", label: "COPY" },
  { value: "s3:ObjectCreated:CompleteMultipartUpload", label: "Multipart upload completed" },
  { value: "s3:ObjectRemoved:*", label: "All object delete events" },
  { value: "s3:ObjectRemoved:Delete", label: "Permanently deleted" },
  { value: "s3:ObjectRemoved:DeleteMarkerCreated", label: "Delete marker created" },
  { value: "s3:ObjectTagging:*", label: "All object tagging events" },
] as const;
