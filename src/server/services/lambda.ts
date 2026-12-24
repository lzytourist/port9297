import "server-only";
import { AttachRolePolicyCommand, CreateRoleCommand } from "@aws-sdk/client-iam";
import {
  CreateFunctionCommand,
  DeleteFunctionCommand,
  GetFunctionCommand,
  InvokeCommand,
  ListFunctionsCommand,
  UpdateFunctionCodeCommand,
  UpdateFunctionConfigurationCommand,
  waitUntilFunctionActiveV2,
  waitUntilFunctionUpdatedV2,
  type FunctionConfiguration,
  type LambdaClient,
} from "@aws-sdk/client-lambda";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { starterCode, type RuntimeId } from "@/lib/lambda";
import { fetchFromEmulator, getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { Target } from "@/server/services/s3";

const lambda = (t: Target): Promise<LambdaClient> => getClient("lambda", t.port, t.region);

/** How long to wait for a function to become ready. Local emulators are quick. */
const WAIT = { maxWaitTime: 60, minDelay: 1, maxDelay: 2 };

export interface FunctionSummary {
  name: string;
  arn?: string;
  runtime?: string;
  handler?: string;
  memorySize?: number;
  timeout?: number;
  codeSize?: number;
  description?: string;
  lastModified?: string;
  role?: string;
  environment: Record<string, string>;
  state?: string;
  lastUpdateStatus?: string;
}

function summarize(c: FunctionConfiguration): FunctionSummary {
  return {
    name: c.FunctionName!,
    arn: c.FunctionArn,
    runtime: c.Runtime,
    handler: c.Handler,
    memorySize: c.MemorySize,
    timeout: c.Timeout,
    codeSize: c.CodeSize,
    description: c.Description || undefined,
    lastModified: c.LastModified,
    role: c.Role,
    environment: c.Environment?.Variables ?? {},
    state: c.State,
    lastUpdateStatus: c.LastUpdateStatus,
  };
}

export async function listFunctions(t: Target): Promise<FunctionSummary[]> {
  const client = await lambda(t);
  const all: FunctionSummary[] = [];
  let marker: string | undefined;
  do {
    const page = await client.send(new ListFunctionsCommand({ Marker: marker }));
    all.push(...(page.Functions ?? []).map(summarize));
    marker = page.NextMarker;
  } while (marker);
  return all;
}

export interface CodeFile {
  path: string;
  /** Text content, or null for binary or very large files (shown but not editable). */
  content: string | null;
  size: number;
}

const MAX_EDITABLE_FILE = 256 * 1024;
const MAX_EDITABLE_TOTAL = 1024 * 1024;

function isText(bytes: Uint8Array): boolean {
  return !bytes.subarray(0, 8000).includes(0);
}

async function downloadCode(t: Target, name: string): Promise<Record<string, Uint8Array>> {
  const result = await (await lambda(t)).send(new GetFunctionCommand({ FunctionName: name }));
  if (!result.Code?.Location) return {};
  const zip = await fetchFromEmulator(t.port, result.Code.Location);
  return unzipSync(zip);
}

/** Function settings plus its code files, for the function page. */
export async function getFunction(t: Target, name: string) {
  const result = await (await lambda(t)).send(new GetFunctionCommand({ FunctionName: name }));
  const config = summarize(result.Configuration ?? {});

  let files: CodeFile[] = [];
  let codeError: string | undefined;
  try {
    const unzipped = result.Code?.Location ? unzipSync(await fetchFromEmulator(t.port, result.Code.Location)) : {};
    let editableBudget = MAX_EDITABLE_TOTAL;
    files = Object.entries(unzipped)
      .filter(([path]) => !path.endsWith("/"))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, bytes]) => {
        const editable = isText(bytes) && bytes.length <= MAX_EDITABLE_FILE && bytes.length <= editableBudget;
        if (editable) editableBudget -= bytes.length;
        return { path, size: bytes.length, content: editable ? strFromU8(bytes) : null };
      });
  } catch (error) {
    codeError = `Couldn't load the code: ${(error as Error).message}`;
  }
  return { config, files, codeError, packageType: result.Configuration?.PackageType ?? "Zip" };
}

const TRUST_POLICY = JSON.stringify({
  Version: "2012-10-17",
  Statement: [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
});

/**
 * Like the console's "Create a new role with basic Lambda permissions": a role Lambda can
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
      Description: `Execution role for the Lambda function ${functionName}`,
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

export async function createFunction(
  t: Target,
  input: { name: string; runtime: RuntimeId; roleArn?: string; architecture: "x86_64" | "arm64"; zip?: Uint8Array; handler?: string },
) {
  const starter = starterCode(input.runtime);
  const role = input.roleArn || (await createExecutionRole(t, input.name));
  const client = await lambda(t);
  await client.send(
    new CreateFunctionCommand({
      FunctionName: input.name,
      Runtime: input.runtime,
      Role: role,
      Handler: input.handler || starter.handler,
      Architectures: [input.architecture],
      Code: { ZipFile: input.zip ?? zipFiles({ [starter.file]: starter.code }) },
    }),
  );
  await waitUntilFunctionActiveV2({ client, ...WAIT }, { FunctionName: input.name });
  return { name: input.name, role };
}

/** Lambda rejects a change while the previous one is still being applied, so wait first. */
async function waitForUpdates(client: LambdaClient, name: string) {
  await waitUntilFunctionUpdatedV2({ client, ...WAIT }, { FunctionName: name });
}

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

export async function updateConfiguration(
  t: Target,
  name: string,
  changes: { memorySize?: number; timeout?: number; description?: string; handler?: string; environment?: Record<string, string> },
) {
  const client = await lambda(t);
  await waitForUpdates(client, name);
  await client.send(
    new UpdateFunctionConfigurationCommand({
      FunctionName: name,
      MemorySize: changes.memorySize,
      Timeout: changes.timeout,
      Description: changes.description,
      Handler: changes.handler,
      Environment: changes.environment ? { Variables: changes.environment } : undefined,
    }),
  );
  await waitForUpdates(client, name);
}

export interface InvokeResult {
  statusCode?: number;
  functionError?: string;
  /** The function's response, as text (usually JSON). */
  response: string;
  /** The last 4 KB of the function's log output. */
  logs: string;
  requestId?: string;
  durationMs: number;
}

/** Runs the function synchronously, like the console's Test button, including the log tail. */
export async function invokeFunction(t: Target, name: string, event: string): Promise<InvokeResult> {
  const client = await lambda(t);
  const started = performance.now();
  const result = await client.send(
    new InvokeCommand({ FunctionName: name, Payload: strToU8(event), LogType: "Tail" }),
  );
  return {
    statusCode: result.StatusCode,
    functionError: result.FunctionError,
    response: result.Payload ? strFromU8(result.Payload) : "",
    logs: result.LogResult ? Buffer.from(result.LogResult, "base64").toString("utf8") : "",
    requestId: result.$metadata.requestId,
    durationMs: Math.round(performance.now() - started),
  };
}

export async function deleteFunction(t: Target, name: string) {
  await (await lambda(t)).send(new DeleteFunctionCommand({ FunctionName: name }));
}

/** Checks a function name taken from a URL. */
export function functionParam(value: string): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(value)) {
    throw new HttpError(400, "InvalidFunctionName", `"${value}" is not a valid function name.`);
  }
  return value;
}
