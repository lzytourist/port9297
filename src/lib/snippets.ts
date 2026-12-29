/**
 * Turns a recorded API call into the matching AWS CLI command and SDK code, so learners
 * can see what each click does. Pure functions: used on the server, safe in the browser.
 */

/** Stand-in for binary input (file bodies, zip files) in recorded calls. */
export interface BlobPlaceholder {
  __blob: true;
  bytes?: number;
}

export function isBlob(value: unknown): value is BlobPlaceholder {
  return typeof value === "object" && value !== null && (value as BlobPlaceholder).__blob === true;
}

/** How each service is named in the CLI, the JS SDK package and boto3. */
export const SERVICE_NAMES: Record<string, { cli: string; jsPackage: string; jsClient: string; boto3: string }> = {
  s3: { cli: "s3api", jsPackage: "@aws-sdk/client-s3", jsClient: "S3Client", boto3: "s3" },
  lambda: { cli: "lambda", jsPackage: "@aws-sdk/client-lambda", jsClient: "LambdaClient", boto3: "lambda" },
  dynamodb: { cli: "dynamodb", jsPackage: "@aws-sdk/client-dynamodb", jsClient: "DynamoDBClient", boto3: "dynamodb" },
  iam: { cli: "iam", jsPackage: "@aws-sdk/client-iam", jsClient: "IAMClient", boto3: "iam" },
  logs: { cli: "logs", jsPackage: "@aws-sdk/client-cloudwatch-logs", jsClient: "CloudWatchLogsClient", boto3: "logs" },
  sts: { cli: "sts", jsPackage: "@aws-sdk/client-sts", jsClient: "STSClient", boto3: "sts" },
  sqs: { cli: "sqs", jsPackage: "@aws-sdk/client-sqs", jsClient: "SQSClient", boto3: "sqs" },
  sns: { cli: "sns", jsPackage: "@aws-sdk/client-sns", jsClient: "SNSClient", boto3: "sns" },
  apigatewayv2: { cli: "apigatewayv2", jsPackage: "@aws-sdk/client-apigatewayv2", jsClient: "ApiGatewayV2Client", boto3: "apigatewayv2" },
  states: { cli: "stepfunctions", jsPackage: "@aws-sdk/client-sfn", jsClient: "SFNClient", boto3: "stepfunctions" },
  ssm: { cli: "ssm", jsPackage: "@aws-sdk/client-ssm", jsClient: "SSMClient", boto3: "ssm" },
  secretsmanager: { cli: "secretsmanager", jsPackage: "@aws-sdk/client-secrets-manager", jsClient: "SecretsManagerClient", boto3: "secretsmanager" },
  events: { cli: "events", jsPackage: "@aws-sdk/client-eventbridge", jsClient: "EventBridgeClient", boto3: "events" },
  schemas: { cli: "schemas", jsPackage: "@aws-sdk/client-schemas", jsClient: "SchemasClient", boto3: "schemas" },
  "application-autoscaling": {
    cli: "application-autoscaling",
    jsPackage: "@aws-sdk/client-application-auto-scaling",
    jsClient: "ApplicationAutoScalingClient",
    boto3: "application-autoscaling",
  },
  kinesis: { cli: "kinesis", jsPackage: "@aws-sdk/client-kinesis", jsClient: "KinesisClient", boto3: "kinesis" },
  kms: { cli: "kms", jsPackage: "@aws-sdk/client-kms", jsClient: "KMSClient", boto3: "kms" },
  cloudwatch: { cli: "cloudwatch", jsPackage: "@aws-sdk/client-cloudwatch", jsClient: "CloudWatchClient", boto3: "cloudwatch" },
  firehose: { cli: "firehose", jsPackage: "@aws-sdk/client-firehose", jsClient: "FirehoseClient", boto3: "firehose" },
  ec2: { cli: "ec2", jsPackage: "@aws-sdk/client-ec2", jsClient: "EC2Client", boto3: "ec2" },
  rds: { cli: "rds", jsPackage: "@aws-sdk/client-rds", jsClient: "RDSClient", boto3: "rds" },
  "rds-data": { cli: "rds-data", jsPackage: "@aws-sdk/client-rds-data", jsClient: "RDSDataClient", boto3: "rds-data" },
  cloudformation: { cli: "cloudformation", jsPackage: "@aws-sdk/client-cloudformation", jsClient: "CloudFormationClient", boto3: "cloudformation" },
  elbv2: { cli: "elbv2", jsPackage: "@aws-sdk/client-elastic-load-balancing-v2", jsClient: "ElasticLoadBalancingV2Client", boto3: "elbv2" },
  autoscaling: { cli: "autoscaling", jsPackage: "@aws-sdk/client-auto-scaling", jsClient: "AutoScalingClient", boto3: "autoscaling" },
  ecs: { cli: "ecs", jsPackage: "@aws-sdk/client-ecs", jsClient: "ECSClient", boto3: "ecs" },
  ecr: { cli: "ecr", jsPackage: "@aws-sdk/client-ecr", jsClient: "ECRClient", boto3: "ecr" },
  route53: { cli: "route53", jsPackage: "@aws-sdk/client-route-53", jsClient: "Route53Client", boto3: "route53" },
  acm: { cli: "acm", jsPackage: "@aws-sdk/client-acm", jsClient: "ACMClient", boto3: "acm" },
  cloudfront: { cli: "cloudfront", jsPackage: "@aws-sdk/client-cloudfront", jsClient: "CloudFrontClient", boto3: "cloudfront" },
  "cognito-idp": {
    cli: "cognito-idp",
    jsPackage: "@aws-sdk/client-cognito-identity-provider",
    jsClient: "CognitoIdentityProviderClient",
    boto3: "cognito-idp",
  },
  "cognito-identity": {
    cli: "cognito-identity",
    jsPackage: "@aws-sdk/client-cognito-identity",
    jsClient: "CognitoIdentityClient",
    boto3: "cognito-identity",
  },
  elasticache: {
    cli: "elasticache",
    jsPackage: "@aws-sdk/client-elasticache",
    jsClient: "ElastiCacheClient",
    boto3: "elasticache",
  },
  cloudtrail: {
    cli: "cloudtrail",
    jsPackage: "@aws-sdk/client-cloudtrail",
    jsClient: "CloudTrailClient",
    boto3: "cloudtrail",
  },
  configservice: {
    cli: "configservice",
    jsPackage: "@aws-sdk/client-config-service",
    jsClient: "ConfigServiceClient",
    boto3: "config",
  },
  sesv2: {
    cli: "sesv2",
    jsPackage: "@aws-sdk/client-sesv2",
    jsClient: "SESv2Client",
    boto3: "sesv2",
  },
  athena: {
    cli: "athena",
    jsPackage: "@aws-sdk/client-athena",
    jsClient: "AthenaClient",
    boto3: "athena",
  },
  glue: {
    cli: "glue",
    jsPackage: "@aws-sdk/client-glue",
    jsClient: "GlueClient",
    boto3: "glue",
  },
  scheduler: {
    cli: "scheduler",
    jsPackage: "@aws-sdk/client-scheduler",
    jsClient: "SchedulerClient",
    boto3: "scheduler",
  },
  pipes: {
    cli: "pipes",
    jsPackage: "@aws-sdk/client-pipes",
    jsClient: "PipesClient",
    boto3: "pipes",
  },
};

/**
 * Port of botocore's `xform_name`: `ListObjectsV2` → `list-objects-v2`, `FunctionName` → `function-name`.
 * The AWS CLI derives its command and option names this way.
 */
export function xformName(name: string, sep = "-"): string {
  if (name.includes(sep)) return name;
  let base = name;
  let suffix = "";
  const plural = /[A-Z]{2,}s$/.exec(base);
  if (plural) {
    suffix = sep + plural[0].toLowerCase();
    base = base.slice(0, -plural[0].length);
  }
  const s1 = base.replace(/(.)([A-Z][a-z]+)/g, `$1${sep}$2`);
  return s1.replace(/([a-z0-9])([A-Z])/g, `$1${sep}$2`).toLowerCase() + suffix;
}

/** Quotes a value for a POSIX shell. */
export function shellQuote(value: string): string {
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Positional output file some CLI commands require. */
const OUTFILE: Record<string, string> = {
  "s3api get-object": "downloaded-file",
  "lambda invoke": "response.json",
  "cloudfront get-function": "function.js",
};

/** CLI wording for binary parameters, by `service operation param`. */
const BLOB_ARGS: Record<string, string> = {
  "s3api put-object Body": "--body ./file-to-upload",
  "s3api upload-part Body": "--body ./part-file",
  "lambda create-function Code.ZipFile": "--zip-file fileb://function.zip",
  "lambda update-function-code ZipFile": "--zip-file fileb://function.zip",
  "acm import-certificate Certificate": "--certificate fileb://certificate.pem",
  "acm import-certificate PrivateKey": "--private-key fileb://private-key.pem",
  "acm import-certificate CertificateChain": "--certificate-chain fileb://chain.pem",
  "cloudfront create-function FunctionCode": "--function-code fileb://function.js",
  "cloudfront update-function FunctionCode": "--function-code fileb://function.js",
  "cloudfront test-function EventObject": "--event-object fileb://event.json",
};

export function cliCommand(service: string, operation: string, input: Record<string, unknown>): string {
  const cli = SERVICE_NAMES[service]?.cli ?? service;
  const op = xformName(operation);
  const key = `${cli} ${op}`;
  const parts = ["aws", cli, op];

  for (const [name, value] of Object.entries(input)) {
    if (value === undefined || value === null) continue;

    // Lambda's Code is a structure; its ZipFile is passed as its own option.
    if (key === "lambda create-function" && name === "Code" && isBlob((value as { ZipFile?: unknown }).ZipFile)) {
      parts.push(BLOB_ARGS["lambda create-function Code.ZipFile"]);
      continue;
    }
    if (isBlob(value)) {
      if (value.bytes === 0) continue; // e.g. an S3 folder marker: no body at all
      if (key === "lambda invoke" && name === "Payload") {
        parts.push("--payload file://event.json", "--cli-binary-format raw-in-base64-out");
      } else {
        parts.push(BLOB_ARGS[`${key} ${name}`] ?? `--${xformName(name)} fileb://${xformName(name)}.bin`);
      }
      continue;
    }

    const option = `--${xformName(name)}`;
    if (typeof value === "boolean") {
      parts.push(value ? option : `--no-${xformName(name)}`);
    } else if (typeof value === "number") {
      parts.push(option, String(value));
    } else if (typeof value === "string") {
      parts.push(option, shellQuote(value));
    } else {
      parts.push(option, shellQuote(JSON.stringify(value)));
    }
  }

  if (OUTFILE[key]) parts.push(OUTFILE[key]);
  return parts.join(" ");
}

function jsValue(value: unknown, indent: string): string {
  if (isBlob(value)) return "fileContents /* Buffer or Uint8Array */";
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const inner = value.map((v) => `${indent}  ${jsValue(v, indent + "  ")}`).join(",\n");
    return `[\n${inner},\n${indent}]`;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return "{}";
    const inner = entries
      .map(([k, v]) => `${indent}  ${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${jsValue(v, indent + "  ")}`)
      .join(",\n");
    return `{\n${inner},\n${indent}}`;
  }
  return JSON.stringify(value);
}

export function jsSnippet(service: string, operation: string, input: Record<string, unknown>): string {
  const names = SERVICE_NAMES[service];
  if (!names) return `// No JavaScript example for ${service}.`;
  const command = `${operation}Command`;
  return [
    `import { ${names.jsClient}, ${command} } from "${names.jsPackage}";`,
    "",
    `const client = new ${names.jsClient}({});`,
    `const response = await client.send(new ${command}(${jsValue(input, "")}));`,
  ].join("\n");
}

function pyValue(value: unknown, indent: string): string {
  if (isBlob(value)) return "file_contents  # bytes";
  if (value === null || value === undefined) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    return `[\n${value.map((v) => `${indent}    ${pyValue(v, indent + "    ")}`).join(",\n")},\n${indent}]`;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return "{}";
    return `{\n${entries.map(([k, v]) => `${indent}    ${JSON.stringify(k)}: ${pyValue(v, indent + "    ")}`).join(",\n")},\n${indent}}`;
  }
  return JSON.stringify(value);
}

export function pythonSnippet(service: string, operation: string, input: Record<string, unknown>): string {
  const client = SERVICE_NAMES[service]?.boto3 ?? service;
  const args = Object.entries(input)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `    ${k}=${pyValue(v, "    ")},`);
  const call = args.length ? `(\n${args.join("\n")}\n)` : "()";
  return [
    "import boto3",
    "",
    `client = boto3.client("${client}")`,
    `response = client.${xformName(operation, "_")}${call}`,
  ].join("\n");
}

export interface Snippets {
  cli: string;
  javascript: string;
  python: string;
}

/** The call log's name for a presigned GetObject URL, which is signed locally and never sent. */
export const PRESIGN_OPERATION = "PresignGetObject";

function presignSnippets(input: Record<string, unknown>): Snippets {
  const bucket = String(input.Bucket);
  const key = String(input.Key);
  const expires = Number(input.ExpiresIn);
  const version = input.VersionId ? String(input.VersionId) : undefined;
  return {
    // The CLI's `s3 presign` has no version option.
    cli: `aws s3 presign ${shellQuote(`s3://${bucket}/${key}`)} --expires-in ${expires}`,
    javascript: [
      `import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";`,
      `import { getSignedUrl } from "@aws-sdk/s3-request-presigner";`,
      ``,
      `const client = new S3Client({});`,
      `const command = new GetObjectCommand(${JSON.stringify({ Bucket: bucket, Key: key, ...(version ? { VersionId: version } : {}) }, null, 2)});`,
      `const url = await getSignedUrl(client, command, { expiresIn: ${expires} });`,
    ].join("\n"),
    python: [
      `import boto3`,
      ``,
      `client = boto3.client("s3")`,
      `url = client.generate_presigned_url(`,
      `    "get_object",`,
      `    Params=${JSON.stringify({ Bucket: bucket, Key: key, ...(version ? { VersionId: version } : {}) })},`,
      `    ExpiresIn=${expires},`,
      `)`,
    ].join("\n"),
  };
}

export function snippetsFor(service: string, operation: string, input: Record<string, unknown>): Snippets {
  if (service === "s3" && operation === PRESIGN_OPERATION) return presignSnippets(input);
  return {
    cli: cliCommand(service, operation, input),
    javascript: jsSnippet(service, operation, input),
    python: pythonSnippet(service, operation, input),
  };
}
