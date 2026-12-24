import "server-only";
import { AttachRolePolicyCommand, CreateRoleCommand } from "@aws-sdk/client-iam";
import {
  AddPermissionCommand,
  CreateAliasCommand,
  CreateEventSourceMappingCommand,
  CreateFunctionCommand,
  CreateFunctionUrlConfigCommand,
  DeleteAliasCommand,
  DeleteEventSourceMappingCommand,
  DeleteFunctionCommand,
  DeleteFunctionConcurrencyCommand,
  DeleteFunctionEventInvokeConfigCommand,
  DeleteFunctionUrlConfigCommand,
  DeleteLayerVersionCommand,
  DeleteProvisionedConcurrencyConfigCommand,
  GetAccountSettingsCommand,
  GetFunctionCommand,
  GetFunctionConcurrencyCommand,
  GetFunctionEventInvokeConfigCommand,
  GetFunctionRecursionConfigCommand,
  GetFunctionUrlConfigCommand,
  GetLayerVersionCommand,
  GetPolicyCommand,
  InvokeCommand,
  ListAliasesCommand,
  ListEventSourceMappingsCommand,
  ListFunctionsCommand,
  ListLayersCommand,
  ListLayerVersionsCommand,
  ListProvisionedConcurrencyConfigsCommand,
  ListTagsCommand,
  ListVersionsByFunctionCommand,
  PublishLayerVersionCommand,
  PublishVersionCommand,
  PutFunctionConcurrencyCommand,
  PutFunctionEventInvokeConfigCommand,
  PutFunctionRecursionConfigCommand,
  PutProvisionedConcurrencyConfigCommand,
  RemovePermissionCommand,
  TagResourceCommand,
  UntagResourceCommand,
  UpdateAliasCommand,
  UpdateFunctionCodeCommand,
  UpdateFunctionConfigurationCommand,
  UpdateFunctionUrlConfigCommand,
  waitUntilFunctionActiveV2,
  waitUntilFunctionUpdatedV2,
  type Architecture,
  type EventSourceMappingConfiguration,
  type FunctionConfiguration,
  type LambdaClient,
  type Runtime,
} from "@aws-sdk/client-lambda";
import { GetBucketNotificationConfigurationCommand, PutBucketNotificationConfigurationCommand } from "@aws-sdk/client-s3";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import {
  parseReport,
  resourceNameOf,
  starterCode,
  type Alias,
  type AsyncConfig,
  type CodeFile,
  type Cors,
  type FunctionConfig,
  type FunctionDetails,
  type FunctionSettings,
  type FunctionSummary,
  type InvokeResult,
  type PolicyStatement,
  type ProvisionedConfig,
  type RuntimeId,
  type TagPair,
  type Trigger,
  type Version,
} from "@/lib/lambda";
import { fetchFromEmulator, getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { Target } from "@/server/services/s3";

const lambda = (t: Target): Promise<LambdaClient> => getClient("lambda", t.port, t.region);

/** How long to wait for a function to become ready. Local emulators are quick. */
const WAIT = { maxWaitTime: 60, minDelay: 1, maxDelay: 2 };

/** Runs a call, returning null when it fails with one of the given error names. */
async function optional<T>(promise: Promise<T>, ...codes: string[]): Promise<T | null> {
  try {
    return await promise;
  } catch (error) {
    if (codes.includes((error as { name?: string }).name ?? "")) return null;
    throw error;
  }
}

function toConfig(c: FunctionConfiguration): FunctionConfig {
  return {
    name: c.FunctionName!,
    arn: c.FunctionArn!,
    version: c.Version ?? "$LATEST",
    description: c.Description ?? "",
    runtime: c.Runtime,
    handler: c.Handler,
    architecture: c.Architectures?.[0] === "arm64" ? "arm64" : "x86_64",
    memorySize: c.MemorySize ?? 128,
    timeout: c.Timeout ?? 3,
    ephemeralStorage: c.EphemeralStorage?.Size ?? 512,
    role: c.Role ?? "",
    environment: c.Environment?.Variables ?? {},
    layers: (c.Layers ?? []).map((l) => ({ arn: l.Arn!, codeSize: l.CodeSize })),
    state: c.State,
    stateReason: c.StateReason,
    lastUpdateStatus: c.LastUpdateStatus,
    lastModified: c.LastModified,
    codeSize: c.CodeSize ?? 0,
    codeSha256: c.CodeSha256,
    packageType: c.PackageType ?? "Zip",
    logging: {
      format: c.LoggingConfig?.LogFormat === "JSON" ? "JSON" : "Text",
      applicationLevel: c.LoggingConfig?.ApplicationLogLevel,
      systemLevel: c.LoggingConfig?.SystemLogLevel,
      group: c.LoggingConfig?.LogGroup ?? `/aws/lambda/${c.FunctionName}`,
    },
  };
}

// ---------- Functions ----------

export async function listFunctions(t: Target): Promise<FunctionSummary[]> {
  const client = await lambda(t);
  const all: FunctionSummary[] = [];
  let marker: string | undefined;
  do {
    const page = await client.send(new ListFunctionsCommand({ Marker: marker }));
    for (const f of page.Functions ?? []) {
      all.push({
        name: f.FunctionName!,
        arn: f.FunctionArn!,
        description: f.Description ?? "",
        packageType: f.PackageType ?? "Zip",
        runtime: f.Runtime,
        lastModified: f.LastModified,
      });
    }
    marker = page.NextMarker;
  } while (marker);
  return all.sort((a, b) => a.name.localeCompare(b.name));
}

const MAX_EDITABLE_FILE = 256 * 1024;
const MAX_EDITABLE_TOTAL = 3 * 1024 * 1024; // the console's editor handles packages up to 3 MB

function isText(bytes: Uint8Array): boolean {
  return !bytes.subarray(0, 8000).includes(0);
}

async function codeLocation(t: Target, name: string, qualifier?: string) {
  const result = await (await lambda(t)).send(new GetFunctionCommand({ FunctionName: name, Qualifier: qualifier }));
  return { result, location: result.Code?.Location };
}

async function downloadCode(t: Target, name: string): Promise<Record<string, Uint8Array>> {
  const { location } = await codeLocation(t, name);
  if (!location) return {};
  return unzipSync(await fetchFromEmulator(t.port, location));
}

/** The function's .zip, for "Download function code .zip". */
export async function exportCode(t: Target, name: string, qualifier?: string): Promise<Uint8Array> {
  const { location } = await codeLocation(t, name, qualifier);
  if (!location) throw new HttpError(404, "NoCode", "This function has no .zip package.");
  return fetchFromEmulator(t.port, location);
}

/** Function settings plus its code files, for the function page. */
export async function getFunction(t: Target, name: string, qualifier?: string): Promise<FunctionDetails> {
  const { result, location } = await codeLocation(t, name, qualifier);
  const config = toConfig(result.Configuration ?? {});
  let files: CodeFile[] = [];
  let codeError: string | undefined;
  try {
    const unzipped = location ? unzipSync(await fetchFromEmulator(t.port, location)) : {};
    let budget = MAX_EDITABLE_TOTAL;
    files = Object.entries(unzipped)
      .filter(([path]) => !path.endsWith("/"))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, bytes]) => {
        const editable = isText(bytes) && bytes.length <= MAX_EDITABLE_FILE && bytes.length <= budget;
        if (editable) budget -= bytes.length;
        return { path, size: bytes.length, content: editable ? strFromU8(bytes) : null };
      });
  } catch (error) {
    codeError = `Couldn't load the code: ${(error as Error).message}`;
  }
  return { config, files, codeError };
}

const TRUST_POLICY = JSON.stringify({
  Version: "2012-10-17",
  Statement: [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
});

/**
 * The console's "Create a new role with basic Lambda permissions": a role Lambda can
 * assume, with the managed policy that allows writing logs.
 */
async function createExecutionRole(t: Target, functionName: string): Promise<string> {
  const iam = await getClient("iam", t.port, t.region);
  const roleName = `${functionName}-role-${Math.random().toString(36).slice(2, 10)}`;
  const { Role } = await iam.send(
    new CreateRoleCommand({
      RoleName: roleName,
      Path: "/service-role/",
      AssumeRolePolicyDocument: TRUST_POLICY,
    }),
  );
  await iam.send(
    new AttachRolePolicyCommand({
      RoleName: roleName,
      PolicyArn: "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole",
    }),
  );
  return Role!.Arn!;
}

export function zipFiles(files: Record<string, string | Uint8Array>): Uint8Array {
  return zipSync(
    Object.fromEntries(Object.entries(files).map(([path, data]) => [path, typeof data === "string" ? strToU8(data) : data])),
    { level: 6 },
  );
}

export interface CreateFunctionInput {
  name: string;
  runtime: RuntimeId;
  architecture: "x86_64" | "arm64";
  /** An existing role, or null for "Create a new role with basic Lambda permissions". */
  roleArn: string | null;
  url: { authType: "AWS_IAM" | "NONE"; invokeMode: "BUFFERED" | "RESPONSE_STREAM"; cors: Cors | null } | null;
  tags: TagPair[];
}

export async function createFunction(t: Target, input: CreateFunctionInput) {
  const starter = starterCode(input.runtime);
  const role = input.roleArn || (await createExecutionRole(t, input.name));
  const client = await lambda(t);
  await client.send(
    new CreateFunctionCommand({
      FunctionName: input.name,
      Runtime: input.runtime as Runtime,
      Role: role,
      Handler: starter.handler,
      Architectures: [input.architecture],
      Code: { ZipFile: zipFiles({ [starter.file]: starter.code }) },
      Tags: input.tags.length ? Object.fromEntries(input.tags.map((x) => [x.key, x.value])) : undefined,
    }),
  );
  await waitUntilFunctionActiveV2({ client, ...WAIT }, { FunctionName: input.name });
  if (input.url) await setFunctionUrl(t, input.name, input.url, false);
  return { name: input.name, role };
}

export async function deleteFunction(t: Target, name: string, qualifier?: string) {
  await (await lambda(t)).send(new DeleteFunctionCommand({ FunctionName: name, Qualifier: qualifier }));
}

/** Lambda rejects a change while the previous one is still being applied, so wait first. */
async function waitForUpdates(client: LambdaClient, name: string) {
  await waitUntilFunctionUpdatedV2({ client, ...WAIT }, { FunctionName: name });
}

// ---------- Code ----------

/**
 * Deploys edited text files. Files that weren't sent (binary or large ones) are kept
 * from the current package.
 */
export async function deployFiles(t: Target, name: string, files: Record<string, string>) {
  const current = await downloadCode(t, name);
  const merged: Record<string, string | Uint8Array> = { ...current, ...files };
  for (const path of Object.keys(merged)) if (path.endsWith("/")) delete merged[path];
  await deployZip(t, name, zipFiles(merged));
}

export async function deployZip(t: Target, name: string, zip: Uint8Array) {
  const client = await lambda(t);
  await waitForUpdates(client, name);
  await client.send(new UpdateFunctionCodeCommand({ FunctionName: name, ZipFile: zip }));
  await waitForUpdates(client, name);
}

/** "Upload from Amazon S3 location": the .zip at an s3:// or https:// link. */
export async function deployFromS3(t: Target, name: string, link: string) {
  const s3 = link.match(/^s3:\/\/([^/]+)\/(.+)$/) ?? link.match(/^https:\/\/([^./]+)\.s3[.-][^/]*\/(.+)$/);
  if (!s3) throw new HttpError(400, "InvalidS3Link", "Enter a link such as s3://bucket/function.zip.");
  const client = await lambda(t);
  await waitForUpdates(client, name);
  await client.send(new UpdateFunctionCodeCommand({ FunctionName: name, S3Bucket: s3[1], S3Key: decodeURIComponent(s3[2]) }));
  await waitForUpdates(client, name);
}

/** "Runtime settings": runtime and handler are configuration; the architecture is set with the code. */
export async function setRuntimeSettings(
  t: Target,
  name: string,
  settings: { runtime: string; handler: string; architecture: "x86_64" | "arm64" },
) {
  const client = await lambda(t);
  await waitForUpdates(client, name);
  const current = toConfig((await client.send(new GetFunctionCommand({ FunctionName: name }))).Configuration ?? {});
  if (current.runtime !== settings.runtime || current.handler !== settings.handler) {
    await client.send(
      new UpdateFunctionConfigurationCommand({ FunctionName: name, Runtime: settings.runtime as Runtime, Handler: settings.handler }),
    );
    await waitForUpdates(client, name);
  }
  if (current.architecture !== settings.architecture) {
    const zip = await exportCode(t, name);
    await client.send(
      new UpdateFunctionCodeCommand({ FunctionName: name, ZipFile: zip, Architectures: [settings.architecture as Architecture] }),
    );
    await waitForUpdates(client, name);
  }
}

// ---------- Configuration ----------

async function updateConfig(t: Target, name: string, fields: Omit<ConstructorParameters<typeof UpdateFunctionConfigurationCommand>[0], "FunctionName">) {
  const client = await lambda(t);
  await waitForUpdates(client, name);
  await client.send(new UpdateFunctionConfigurationCommand({ FunctionName: name, ...fields }));
  await waitForUpdates(client, name);
}

export interface GeneralInput {
  description: string;
  memory: number;
  ephemeral: number;
  timeout: number;
  role: string;
}

export async function setGeneral(t: Target, name: string, g: GeneralInput) {
  await updateConfig(t, name, {
    Description: g.description,
    MemorySize: g.memory,
    EphemeralStorage: { Size: g.ephemeral },
    Timeout: g.timeout,
    Role: g.role,
  });
}

export async function setEnvironment(t: Target, name: string, vars: Record<string, string>) {
  await updateConfig(t, name, { Environment: { Variables: vars } });
}

export async function setLayers(t: Target, name: string, arns: string[]) {
  await updateConfig(t, name, { Layers: arns });
}

export async function setLogging(
  t: Target,
  name: string,
  logging: { format: "Text" | "JSON"; applicationLevel?: string; systemLevel?: string; group: string },
) {
  await updateConfig(t, name, {
    LoggingConfig: {
      LogFormat: logging.format,
      ApplicationLogLevel: logging.format === "JSON" ? (logging.applicationLevel as never) : undefined,
      SystemLogLevel: logging.format === "JSON" ? (logging.systemLevel as never) : undefined,
      LogGroup: logging.group,
    },
  });
}

export async function setTags(t: Target, name: string, tags: TagPair[]) {
  const client = await lambda(t);
  const arn = (await client.send(new GetFunctionCommand({ FunctionName: name }))).Configuration!.FunctionArn!;
  const current = (await client.send(new ListTagsCommand({ Resource: arn }))).Tags ?? {};
  const removed = Object.keys(current).filter((k) => !tags.some((x) => x.key === k));
  if (removed.length) await client.send(new UntagResourceCommand({ Resource: arn, TagKeys: removed }));
  if (tags.length) await client.send(new TagResourceCommand({ Resource: arn, Tags: Object.fromEntries(tags.map((x) => [x.key, x.value])) }));
}

/** Tags, function URL, concurrency, permissions, triggers and async settings. */
export async function getSettings(t: Target, name: string): Promise<FunctionSettings> {
  const client = await lambda(t);
  const fn = await client.send(new GetFunctionCommand({ FunctionName: name }));
  const arn = fn.Configuration!.FunctionArn!;
  const [tags, url, concurrency, account, provisioned, policy, mappings, asyncConfig, recursion] = await Promise.all([
    client.send(new ListTagsCommand({ Resource: arn })),
    optional(client.send(new GetFunctionUrlConfigCommand({ FunctionName: name })), "ResourceNotFoundException"),
    client.send(new GetFunctionConcurrencyCommand({ FunctionName: name })),
    client.send(new GetAccountSettingsCommand({})),
    client.send(new ListProvisionedConcurrencyConfigsCommand({ FunctionName: name })),
    optional(client.send(new GetPolicyCommand({ FunctionName: name })), "ResourceNotFoundException"),
    client.send(new ListEventSourceMappingsCommand({ FunctionName: name })),
    optional(client.send(new GetFunctionEventInvokeConfigCommand({ FunctionName: name })), "ResourceNotFoundException"),
    optional(client.send(new GetFunctionRecursionConfigCommand({ FunctionName: name })), "ResourceNotFoundException"),
  ]);
  const statements = parsePolicy(policy?.Policy);
  return {
    tags: Object.entries(tags.Tags ?? {}).map(([key, value]) => ({ key, value })),
    url: url
      ? {
          url: url.FunctionUrl!,
          authType: url.AuthType === "NONE" ? "NONE" : "AWS_IAM",
          invokeMode: url.InvokeMode === "RESPONSE_STREAM" ? "RESPONSE_STREAM" : "BUFFERED",
          cors: url.Cors
            ? {
                allowOrigins: url.Cors.AllowOrigins ?? [],
                allowMethods: url.Cors.AllowMethods ?? [],
                allowHeaders: url.Cors.AllowHeaders ?? [],
                exposeHeaders: url.Cors.ExposeHeaders ?? [],
                allowCredentials: url.Cors.AllowCredentials ?? false,
                maxAge: url.Cors.MaxAge,
              }
            : null,
        }
      : null,
    reservedConcurrency: concurrency.ReservedConcurrentExecutions ?? null,
    unreservedAccountConcurrency: account.AccountLimit?.UnreservedConcurrentExecutions ?? 0,
    provisioned: (provisioned.ProvisionedConcurrencyConfigs ?? []).map(
      (p): ProvisionedConfig => ({
        qualifier: p.FunctionArn!.split(":").pop()!,
        requested: p.RequestedProvisionedConcurrentExecutions ?? 0,
        allocated: p.AllocatedProvisionedConcurrentExecutions ?? 0,
        available: p.AvailableProvisionedConcurrentExecutions ?? 0,
        status: p.Status ?? "-",
        statusReason: p.StatusReason,
      }),
    ),
    policy: statements,
    triggers: [...(mappings.EventSourceMappings ?? []).map(mappingTrigger), ...(await s3Triggers(t, arn, statements))],
    async: asyncConfig
      ? {
          maximumEventAgeSeconds: asyncConfig.MaximumEventAgeInSeconds ?? 21600,
          retryAttempts: asyncConfig.MaximumRetryAttempts ?? 2,
          destinations: [
            ...(asyncConfig.DestinationConfig?.OnSuccess?.Destination
              ? [{ condition: "OnSuccess" as const, arn: asyncConfig.DestinationConfig.OnSuccess.Destination }]
              : []),
            ...(asyncConfig.DestinationConfig?.OnFailure?.Destination
              ? [{ condition: "OnFailure" as const, arn: asyncConfig.DestinationConfig.OnFailure.Destination }]
              : []),
          ],
        }
      : null,
    recursiveLoop: recursion?.RecursiveLoop === "Allow" ? "Allow" : "Terminate",
  };
}

// ---------- Resource-based policy ----------

function parsePolicy(policy?: string): PolicyStatement[] {
  if (!policy) return [];
  const doc = JSON.parse(policy) as { Statement?: Record<string, unknown>[] };
  return (doc.Statement ?? []).map((s) => {
    const p = s.Principal as string | Record<string, string | string[]> | undefined;
    const principal = typeof p === "string" ? p : Object.values(p ?? {}).flat().join(", ");
    return {
      sid: String(s.Sid ?? ""),
      effect: String(s.Effect ?? "Allow"),
      principal,
      action: ([] as string[]).concat(s.Action as string | string[]).join(", "),
      conditions: s.Condition ? JSON.stringify(s.Condition) : "",
      json: s,
    };
  });
}

export interface PermissionInput {
  sid: string;
  principal: string;
  action: string;
  sourceArn?: string;
  sourceAccount?: string;
  functionUrlAuthType?: "AWS_IAM" | "NONE";
  invokedViaFunctionUrl?: boolean;
}

export async function addPermission(t: Target, name: string, p: PermissionInput) {
  await (await lambda(t)).send(
    new AddPermissionCommand({
      FunctionName: name,
      StatementId: p.sid,
      Principal: p.principal,
      Action: p.action,
      SourceArn: p.sourceArn || undefined,
      SourceAccount: p.sourceAccount || undefined,
      FunctionUrlAuthType: p.functionUrlAuthType,
      InvokedViaFunctionUrl: p.invokedViaFunctionUrl || undefined,
    }),
  );
}

export async function removePermission(t: Target, name: string, sid: string) {
  await (await lambda(t)).send(new RemovePermissionCommand({ FunctionName: name, StatementId: sid }));
}

// ---------- Function URL ----------

/** Statements the console adds so anyone can call a URL whose auth type is NONE. */
const PUBLIC_URL_STATEMENTS = ["FunctionURLAllowPublicAccess", "FunctionURLInvokeAllowPublicAccess"];

export async function setFunctionUrl(
  t: Target,
  name: string,
  input: { authType: "AWS_IAM" | "NONE"; invokeMode: "BUFFERED" | "RESPONSE_STREAM"; cors: Cors | null },
  exists: boolean,
) {
  const client = await lambda(t);
  const fields = {
    FunctionName: name,
    AuthType: input.authType,
    InvokeMode: input.invokeMode,
    Cors: input.cors
      ? {
          AllowOrigins: input.cors.allowOrigins,
          AllowMethods: input.cors.allowMethods,
          AllowHeaders: input.cors.allowHeaders,
          ExposeHeaders: input.cors.exposeHeaders,
          AllowCredentials: input.cors.allowCredentials,
          MaxAge: input.cors.maxAge,
        }
      : {},
  };
  if (exists) await client.send(new UpdateFunctionUrlConfigCommand(fields));
  else await client.send(new CreateFunctionUrlConfigCommand(fields));
  if (input.authType === "NONE") {
    const existing = parsePolicy((await optional(client.send(new GetPolicyCommand({ FunctionName: name })), "ResourceNotFoundException"))?.Policy);
    if (!existing.some((s) => s.sid === PUBLIC_URL_STATEMENTS[0])) {
      await addPermission(t, name, { sid: PUBLIC_URL_STATEMENTS[0], principal: "*", action: "lambda:InvokeFunctionUrl", functionUrlAuthType: "NONE" });
    }
    if (!existing.some((s) => s.sid === PUBLIC_URL_STATEMENTS[1])) {
      await addPermission(t, name, { sid: PUBLIC_URL_STATEMENTS[1], principal: "*", action: "lambda:InvokeFunction", invokedViaFunctionUrl: true });
    }
  }
}

export async function deleteFunctionUrl(t: Target, name: string) {
  await (await lambda(t)).send(new DeleteFunctionUrlConfigCommand({ FunctionName: name }));
}

// ---------- Concurrency and recursion ----------

export async function setReservedConcurrency(t: Target, name: string, value: number | null) {
  const client = await lambda(t);
  if (value === null) await client.send(new DeleteFunctionConcurrencyCommand({ FunctionName: name }));
  else await client.send(new PutFunctionConcurrencyCommand({ FunctionName: name, ReservedConcurrentExecutions: value }));
}

export async function setProvisioned(t: Target, name: string, qualifier: string, value: number | null) {
  const client = await lambda(t);
  if (value === null) await client.send(new DeleteProvisionedConcurrencyConfigCommand({ FunctionName: name, Qualifier: qualifier }));
  else {
    await client.send(
      new PutProvisionedConcurrencyConfigCommand({ FunctionName: name, Qualifier: qualifier, ProvisionedConcurrentExecutions: value }),
    );
  }
}

export async function setRecursiveLoop(t: Target, name: string, value: "Allow" | "Terminate") {
  await (await lambda(t)).send(new PutFunctionRecursionConfigCommand({ FunctionName: name, RecursiveLoop: value }));
}

// ---------- Asynchronous invocation and destinations ----------

export async function setAsyncConfig(t: Target, name: string, config: AsyncConfig) {
  const success = config.destinations.find((d) => d.condition === "OnSuccess");
  const failure = config.destinations.find((d) => d.condition === "OnFailure");
  await (await lambda(t)).send(
    new PutFunctionEventInvokeConfigCommand({
      FunctionName: name,
      MaximumEventAgeInSeconds: config.maximumEventAgeSeconds,
      MaximumRetryAttempts: config.retryAttempts,
      DestinationConfig: {
        OnSuccess: success ? { Destination: success.arn } : {},
        OnFailure: failure ? { Destination: failure.arn } : {},
      },
    }),
  );
}

export async function getAsyncConfigOrDefault(t: Target, name: string): Promise<AsyncConfig> {
  return (await getSettings(t, name)).async ?? { maximumEventAgeSeconds: 21600, retryAttempts: 2, destinations: [] };
}

export async function deleteAsyncConfig(t: Target, name: string) {
  await (await lambda(t)).send(new DeleteFunctionEventInvokeConfigCommand({ FunctionName: name }));
}

// ---------- Triggers ----------

function sourceOf(arn: string): Trigger["source"] {
  if (arn.startsWith("arn:aws:sqs:")) return "SQS";
  if (arn.startsWith("arn:aws:dynamodb:")) return "DynamoDB";
  if (arn.startsWith("arn:aws:kinesis:")) return "Kinesis";
  return "Other";
}

function mappingTrigger(m: EventSourceMappingConfiguration): Trigger {
  const arn = m.EventSourceArn ?? "";
  const details = [
    { label: "UUID", value: m.UUID ?? "-" },
    { label: "Batch size", value: String(m.BatchSize ?? "-") },
    { label: "Batch window", value: `${m.MaximumBatchingWindowInSeconds ?? 0} seconds` },
  ];
  if (m.StartingPosition) details.push({ label: "Starting position", value: m.StartingPosition });
  return { id: m.UUID!, source: sourceOf(arn), arn, name: resourceNameOf(arn), state: m.State ?? "-", details };
}

/** S3 triggers: buckets allowed by the policy whose notifications call this function. */
async function s3Triggers(t: Target, functionArn: string, statements: PolicyStatement[]): Promise<Trigger[]> {
  const buckets = new Set<string>();
  for (const s of statements) {
    const arn = JSON.stringify(s.json).match(/arn:aws:s3:::([^"*/]+)/);
    if (s.principal.includes("s3.amazonaws.com") && arn) buckets.add(arn[1]);
  }
  const s3 = await getClient("s3", t.port, t.region);
  const triggers: Trigger[] = [];
  for (const bucket of buckets) {
    const config = await optional(s3.send(new GetBucketNotificationConfigurationCommand({ Bucket: bucket })), "NoSuchBucket");
    for (const c of config?.LambdaFunctionConfigurations ?? []) {
      if (c.LambdaFunctionArn !== functionArn) continue;
      const rules = c.Filter?.Key?.FilterRules ?? [];
      triggers.push({
        id: `s3:${bucket}:${c.Id}`,
        source: "S3",
        arn: `arn:aws:s3:::${bucket}`,
        name: bucket,
        state: "Enabled",
        details: [
          { label: "Notification name", value: c.Id ?? "-" },
          { label: "Event types", value: (c.Events ?? []).join(", ") },
          { label: "Prefix", value: rules.find((r) => r.Name?.toLowerCase() === "prefix")?.Value ?? "-" },
          { label: "Suffix", value: rules.find((r) => r.Name?.toLowerCase() === "suffix")?.Value ?? "-" },
        ],
      });
    }
  }
  return triggers;
}

export type TriggerInput =
  | { source: "S3"; bucket: string; events: string[]; prefix: string; suffix: string }
  | { source: "SQS"; queueArn: string; batchSize: number; batchWindow: number; enabled: boolean }
  | {
      source: "DynamoDB";
      streamArn: string;
      batchSize: number;
      batchWindow: number;
      startingPosition: "LATEST" | "TRIM_HORIZON";
      enabled: boolean;
    };

const randomId = () => crypto.randomUUID();

export async function addTrigger(t: Target, name: string, input: TriggerInput) {
  const client = await lambda(t);
  const functionArn = (await client.send(new GetFunctionCommand({ FunctionName: name }))).Configuration!.FunctionArn!;
  if (input.source === "S3") {
    // As the console does: allow S3 to invoke the function, then add the bucket notification.
    const sid = `lambda-${randomId()}`;
    await addPermission(t, name, {
      sid,
      principal: "s3.amazonaws.com",
      action: "lambda:InvokeFunction",
      sourceArn: `arn:aws:s3:::${input.bucket}`,
      sourceAccount: functionArn.split(":")[4],
    });
    const s3 = await getClient("s3", t.port, t.region);
    const current = await s3.send(new GetBucketNotificationConfigurationCommand({ Bucket: input.bucket }));
    const rules = [
      ...(input.prefix ? [{ Name: "prefix" as const, Value: input.prefix }] : []),
      ...(input.suffix ? [{ Name: "suffix" as const, Value: input.suffix }] : []),
    ];
    try {
      await s3.send(
        new PutBucketNotificationConfigurationCommand({
          Bucket: input.bucket,
          NotificationConfiguration: {
            TopicConfigurations: current.TopicConfigurations,
            QueueConfigurations: current.QueueConfigurations,
            EventBridgeConfiguration: current.EventBridgeConfiguration,
            LambdaFunctionConfigurations: [
              ...(current.LambdaFunctionConfigurations ?? []),
              {
                Id: randomId(),
                LambdaFunctionArn: functionArn,
                Events: input.events as never,
                Filter: rules.length ? { Key: { FilterRules: rules } } : undefined,
              },
            ],
          },
        }),
      );
    } catch (error) {
      await removePermission(t, name, sid);
      throw error;
    }
    return;
  }
  await client.send(
    new CreateEventSourceMappingCommand({
      FunctionName: name,
      EventSourceArn: input.source === "SQS" ? input.queueArn : input.streamArn,
      BatchSize: input.batchSize,
      MaximumBatchingWindowInSeconds: input.batchWindow,
      Enabled: input.enabled,
      StartingPosition: input.source === "DynamoDB" ? input.startingPosition : undefined,
    }),
  );
}

export async function deleteTrigger(t: Target, name: string, id: string) {
  if (!id.startsWith("s3:")) {
    await (await lambda(t)).send(new DeleteEventSourceMappingCommand({ UUID: id }));
    return;
  }
  const [, bucket, notificationId] = id.split(":");
  const s3 = await getClient("s3", t.port, t.region);
  const current = await s3.send(new GetBucketNotificationConfigurationCommand({ Bucket: bucket }));
  const remaining = (current.LambdaFunctionConfigurations ?? []).filter((c) => c.Id !== notificationId);
  await s3.send(
    new PutBucketNotificationConfigurationCommand({
      Bucket: bucket,
      NotificationConfiguration: {
        TopicConfigurations: current.TopicConfigurations,
        QueueConfigurations: current.QueueConfigurations,
        EventBridgeConfiguration: current.EventBridgeConfiguration,
        LambdaFunctionConfigurations: remaining,
      },
    }),
  );
  // Remove the permission the trigger added, once no notification of this bucket uses it.
  const client = await lambda(t);
  const fn = await client.send(new GetFunctionCommand({ FunctionName: name }));
  if (remaining.some((c) => c.LambdaFunctionArn === fn.Configuration!.FunctionArn)) return;
  const policy = parsePolicy((await optional(client.send(new GetPolicyCommand({ FunctionName: name })), "ResourceNotFoundException"))?.Policy);
  for (const s of policy) {
    if (s.principal.includes("s3.amazonaws.com") && JSON.stringify(s.json).includes(`arn:aws:s3:::${bucket}"`)) {
      await removePermission(t, name, s.sid);
    }
  }
}

// ---------- Versions and aliases ----------

export async function listVersions(t: Target, name: string): Promise<Version[]> {
  const client = await lambda(t);
  const all: Version[] = [];
  let marker: string | undefined;
  do {
    const page = await client.send(new ListVersionsByFunctionCommand({ FunctionName: name, Marker: marker }));
    for (const v of page.Versions ?? []) {
      all.push({ version: v.Version!, arn: v.FunctionArn!, description: v.Description ?? "", lastModified: v.LastModified, codeSha256: v.CodeSha256 });
    }
    marker = page.NextMarker;
  } while (marker);
  // Newest first, $LATEST on top, as the console lists them.
  return all.sort((a, b) => (a.version === "$LATEST" ? -1 : b.version === "$LATEST" ? 1 : Number(b.version) - Number(a.version)));
}

export async function publishVersion(t: Target, name: string, description: string) {
  const client = await lambda(t);
  await waitForUpdates(client, name);
  const v = await client.send(new PublishVersionCommand({ FunctionName: name, Description: description || undefined }));
  return { version: v.Version! };
}

export async function listAliases(t: Target, name: string): Promise<Alias[]> {
  const r = await (await lambda(t)).send(new ListAliasesCommand({ FunctionName: name }));
  return (r.Aliases ?? []).map((a) => {
    const [extra] = Object.entries(a.RoutingConfig?.AdditionalVersionWeights ?? {});
    return {
      name: a.Name!,
      arn: a.AliasArn!,
      version: a.FunctionVersion!,
      description: a.Description ?? "",
      additional: extra ? { version: extra[0], weight: extra[1] } : undefined,
    };
  });
}

export interface AliasInput {
  name: string;
  description: string;
  version: string;
  additional: { version: string; weight: number } | null;
}

export async function saveAlias(t: Target, fn: string, a: AliasInput, exists: boolean) {
  const fields = {
    FunctionName: fn,
    Name: a.name,
    Description: a.description,
    FunctionVersion: a.version,
    RoutingConfig: { AdditionalVersionWeights: a.additional ? { [a.additional.version]: a.additional.weight } : {} },
  };
  const client = await lambda(t);
  if (exists) await client.send(new UpdateAliasCommand(fields));
  else await client.send(new CreateAliasCommand(fields));
}

export async function deleteAlias(t: Target, fn: string, alias: string) {
  await (await lambda(t)).send(new DeleteAliasCommand({ FunctionName: fn, Name: alias }));
}

// ---------- Invoke ----------

/** Runs the function synchronously, like the console's Test button, including the log tail. */
export async function invokeFunction(t: Target, name: string, event: string, qualifier?: string): Promise<InvokeResult> {
  const client = await lambda(t);
  const result = await client.send(
    new InvokeCommand({ FunctionName: name, Qualifier: qualifier, Payload: strToU8(event), LogType: "Tail" }),
  );
  const logs = result.LogResult ? Buffer.from(result.LogResult, "base64").toString("utf8") : "";
  return {
    statusCode: result.StatusCode,
    functionError: result.FunctionError,
    executedVersion: result.ExecutedVersion,
    response: result.Payload ? strFromU8(result.Payload) : "",
    logs,
    requestId: result.$metadata.requestId,
    summary: parseReport(logs),
  };
}

// ---------- Layers ----------

export interface LayerSummary {
  name: string;
  arn: string;
  latestVersion: number;
  description: string;
  compatibleRuntimes: string[];
  compatibleArchitectures: string[];
  createdDate?: string;
}

export async function listLayers(t: Target): Promise<LayerSummary[]> {
  const r = await (await lambda(t)).send(new ListLayersCommand({}));
  return (r.Layers ?? []).map((l) => ({
    name: l.LayerName!,
    arn: l.LayerArn!,
    latestVersion: l.LatestMatchingVersion?.Version ?? 0,
    description: l.LatestMatchingVersion?.Description ?? "",
    compatibleRuntimes: l.LatestMatchingVersion?.CompatibleRuntimes ?? [],
    compatibleArchitectures: l.LatestMatchingVersion?.CompatibleArchitectures ?? [],
    createdDate: l.LatestMatchingVersion?.CreatedDate,
  }));
}

export interface LayerVersion {
  version: number;
  arn: string;
  description: string;
  compatibleRuntimes: string[];
  compatibleArchitectures: string[];
  license?: string;
  createdDate?: string;
  codeSize?: number;
}

export async function listLayerVersions(t: Target, layer: string): Promise<LayerVersion[]> {
  const r = await (await lambda(t)).send(new ListLayerVersionsCommand({ LayerName: layer }));
  return (r.LayerVersions ?? []).map((v) => ({
    version: v.Version!,
    arn: v.LayerVersionArn!,
    description: v.Description ?? "",
    compatibleRuntimes: v.CompatibleRuntimes ?? [],
    compatibleArchitectures: v.CompatibleArchitectures ?? [],
    license: v.LicenseInfo,
    createdDate: v.CreatedDate,
  }));
}

/** A layer version's details, for the "Specify an ARN" option and the layers table. */
export async function getLayerVersion(t: Target, arn: string): Promise<LayerVersion> {
  const match = arn.match(/^arn:aws:lambda:[^:]+:\d{12}:layer:([A-Za-z0-9_-]+):(\d+)$/);
  if (!match) throw new HttpError(400, "InvalidLayerArn", "Enter a layer version ARN, ending with the version number.");
  const v = await (await lambda(t)).send(new GetLayerVersionCommand({ LayerName: match[1], VersionNumber: Number(match[2]) }));
  return {
    version: v.Version!,
    arn: v.LayerVersionArn!,
    description: v.Description ?? "",
    compatibleRuntimes: v.CompatibleRuntimes ?? [],
    compatibleArchitectures: v.CompatibleArchitectures ?? [],
    license: v.LicenseInfo,
    createdDate: v.CreatedDate,
    codeSize: v.Content?.CodeSize,
  };
}

export async function publishLayer(
  t: Target,
  input: { name: string; description: string; zip: Uint8Array; runtimes: string[]; architectures: string[]; license: string },
) {
  const r = await (await lambda(t)).send(
    new PublishLayerVersionCommand({
      LayerName: input.name,
      Description: input.description || undefined,
      Content: { ZipFile: input.zip },
      CompatibleRuntimes: input.runtimes.length ? (input.runtimes as Runtime[]) : undefined,
      CompatibleArchitectures: input.architectures.length ? (input.architectures as Architecture[]) : undefined,
      LicenseInfo: input.license || undefined,
    }),
  );
  return { version: r.Version! };
}

export async function deleteLayerVersion(t: Target, layer: string, version: number) {
  await (await lambda(t)).send(new DeleteLayerVersionCommand({ LayerName: layer, VersionNumber: version }));
}

// ---------- Parameter checks ----------

/** Checks a function name taken from a URL. */
export function functionParam(value: string): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(value)) {
    throw new HttpError(400, "InvalidFunctionName", `"${value}" is not a valid function name.`);
  }
  return value;
}

/** A version number, $LATEST or an alias name. */
export function qualifierParam(value: string | null): string | undefined {
  if (!value) return undefined;
  if (!/^(\$LATEST|[A-Za-z0-9_-]{1,128})$/.test(value)) throw new HttpError(400, "InvalidQualifier", `"${value}" is not a valid version or alias.`);
  return value;
}
