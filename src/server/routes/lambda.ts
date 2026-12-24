import "server-only";
import {
  aliasNameError,
  environmentError,
  generalError,
  isRuntime,
  lambdaTagsError,
  statementIdError,
  type AsyncConfig,
  type Cors,
  type TagPair,
} from "@/lib/lambda";
import { HttpError } from "@/server/http";
import type { AliasInput, GeneralInput, PermissionInput, TriggerInput } from "@/server/services/lambda";

const bad = (message: string, code = "InvalidParameter") => new HttpError(400, code, message);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0) : []);
const isArn = (v: string, service: string) => v.startsWith(`arn:aws:${service}:`);

export function tagsParam(value: unknown): TagPair[] {
  if (!Array.isArray(value)) throw bad("Send the tags as a list.");
  const tags = value.map((x) => ({ key: str(obj(x)?.key), value: str(obj(x)?.value) }));
  const problem = lambdaTagsError(tags);
  if (problem) throw bad(problem, "InvalidTags");
  return tags;
}

export function environmentParam(value: unknown): Record<string, string> {
  if (!Array.isArray(value)) throw bad("Send the variables as a list.");
  const vars = value.map((x) => ({ key: str(obj(x)?.key), value: str(obj(x)?.value) }));
  const problem = environmentError(vars);
  if (problem) throw bad(problem, "InvalidEnvironment");
  return Object.fromEntries(vars.map((v) => [v.key, v.value]));
}

export function generalParam(value: unknown): GeneralInput {
  const v = obj(value) ?? {};
  const g = { description: str(v.description), memory: Number(v.memory), ephemeral: Number(v.ephemeral), timeout: Number(v.timeout), role: str(v.role) };
  const problem = generalError(g);
  if (problem) throw bad(problem);
  if (!isArn(g.role, "iam")) throw bad("Choose an execution role.", "InvalidRole");
  return g;
}

export function corsParam(value: unknown): Cors | null {
  if (value === null || value === undefined) return null;
  const v = obj(value);
  if (!v) throw bad("Invalid CORS settings.");
  const maxAge = v.maxAge === undefined || v.maxAge === "" ? undefined : Number(v.maxAge);
  if (maxAge !== undefined && (!Number.isInteger(maxAge) || maxAge < 0 || maxAge > 86400)) {
    throw bad("Max age must be from 0 to 86400 seconds.");
  }
  return {
    allowOrigins: strings(v.allowOrigins),
    allowMethods: strings(v.allowMethods),
    allowHeaders: strings(v.allowHeaders),
    exposeHeaders: strings(v.exposeHeaders),
    allowCredentials: v.allowCredentials === true,
    maxAge,
  };
}

export function urlParam(value: unknown) {
  const v = obj(value);
  if (!v) throw bad("Invalid function URL settings.");
  if (v.authType !== "AWS_IAM" && v.authType !== "NONE") throw bad("Choose an auth type.");
  return {
    authType: v.authType as "AWS_IAM" | "NONE",
    invokeMode: v.invokeMode === "RESPONSE_STREAM" ? ("RESPONSE_STREAM" as const) : ("BUFFERED" as const),
    cors: corsParam(v.cors),
  };
}

export function asyncParam(value: unknown): Omit<AsyncConfig, "destinations"> {
  const v = obj(value) ?? {};
  const age = Number(v.maximumEventAgeSeconds);
  const retries = Number(v.retryAttempts);
  if (!Number.isInteger(age) || age < 60 || age > 21600) throw bad("Maximum age of event must be from 1 minute to 6 hours.");
  if (!Number.isInteger(retries) || retries < 0 || retries > 2) throw bad("Retry attempts must be 0, 1 or 2.");
  return { maximumEventAgeSeconds: age, retryAttempts: retries };
}

export function destinationParam(value: unknown): { condition: "OnSuccess" | "OnFailure"; arn: string } {
  const v = obj(value) ?? {};
  if (v.condition !== "OnSuccess" && v.condition !== "OnFailure") throw bad("Choose On success or On failure.");
  const arn = str(v.arn);
  if (!/^arn:aws:(sqs|sns|lambda|events):/.test(arn)) throw bad("Choose a destination.");
  return { condition: v.condition, arn };
}

export function runtimeSettingsParam(value: unknown) {
  const v = obj(value) ?? {};
  if (!isRuntime(v.runtime)) throw bad("Choose a supported runtime.", "InvalidRuntime");
  const handler = str(v.handler);
  if (!handler || handler.length > 128 || !/^[^\s]+$/.test(handler)) throw bad("Enter a handler, such as index.handler.");
  return { runtime: v.runtime as string, handler, architecture: v.architecture === "arm64" ? ("arm64" as const) : ("x86_64" as const) };
}

const LOG_LEVELS = ["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "FATAL"];
const SYSTEM_LEVELS = ["DEBUG", "INFO", "WARN"];

export function loggingParam(value: unknown) {
  const v = obj(value) ?? {};
  const format = v.format === "JSON" ? ("JSON" as const) : ("Text" as const);
  const group = str(v.group);
  if (!/^[.\-_/#A-Za-z0-9]{1,512}$/.test(group)) throw bad("Enter a valid log group name.");
  if (format === "JSON") {
    if (!LOG_LEVELS.includes(str(v.applicationLevel))) throw bad("Choose an application log level.");
    if (!SYSTEM_LEVELS.includes(str(v.systemLevel))) throw bad("Choose a system log level.");
  }
  return { format, applicationLevel: str(v.applicationLevel), systemLevel: str(v.systemLevel), group };
}

export function permissionParam(value: unknown): PermissionInput {
  const v = obj(value) ?? {};
  const p: PermissionInput = {
    sid: str(v.sid),
    principal: str(v.principal).trim(),
    action: str(v.action),
    sourceArn: str(v.sourceArn).trim() || undefined,
    sourceAccount: str(v.sourceAccount).trim() || undefined,
    functionUrlAuthType: v.functionUrlAuthType === "NONE" || v.functionUrlAuthType === "AWS_IAM" ? v.functionUrlAuthType : undefined,
  };
  const problem = statementIdError(p.sid);
  if (problem) throw bad(problem);
  if (!p.principal) throw bad("Enter a principal.");
  if (!/^lambda:[A-Za-z*]+$/.test(p.action)) throw bad("Choose an action.");
  if (p.sourceAccount && !/^\d{12}$/.test(p.sourceAccount)) throw bad("Source accounts are 12-digit account IDs.");
  return p;
}

export function triggerParam(value: unknown): TriggerInput {
  const v = obj(value) ?? {};
  const batch = (min: number, max: number) => {
    const n = Number(v.batchSize);
    if (!Number.isInteger(n) || n < min || n > max) throw bad(`Batch size must be from ${min} to ${max}.`);
    return n;
  };
  const windowSeconds = () => {
    const n = v.batchWindow === undefined || v.batchWindow === "" ? 0 : Number(v.batchWindow);
    if (!Number.isInteger(n) || n < 0 || n > 300) throw bad("Batch window must be from 0 to 300 seconds.");
    return n;
  };
  switch (v.source) {
    case "S3": {
      const bucket = str(v.bucket);
      if (!bucket) throw bad("Choose a bucket.");
      const events = strings(v.events);
      if (!events.length) throw bad("Choose at least one event type.");
      return { source: "S3", bucket, events, prefix: str(v.prefix), suffix: str(v.suffix) };
    }
    case "SQS": {
      const queueArn = str(v.queueArn);
      if (!isArn(queueArn, "sqs")) throw bad("Choose an SQS queue.");
      return { source: "SQS", queueArn, batchSize: batch(1, 10000), batchWindow: windowSeconds(), enabled: v.enabled !== false };
    }
    case "DynamoDB": {
      const streamArn = str(v.streamArn);
      if (!isArn(streamArn, "dynamodb")) throw bad("Choose a DynamoDB table.");
      const startingPosition = v.startingPosition === "TRIM_HORIZON" ? "TRIM_HORIZON" : "LATEST";
      return { source: "DynamoDB", streamArn, batchSize: batch(1, 10000), batchWindow: windowSeconds(), startingPosition, enabled: v.enabled !== false };
    }
    default:
      throw bad("Choose a trigger source.");
  }
}

export function aliasParam(value: unknown): AliasInput {
  const v = obj(value) ?? {};
  const a: AliasInput = { name: str(v.name), description: str(v.description), version: str(v.version), additional: null };
  const problem = aliasNameError(a.name);
  if (problem) throw bad(problem);
  if (a.description.length > 256) throw bad("Descriptions can be at most 256 characters.");
  if (!/^(\$LATEST|\d+)$/.test(a.version)) throw bad("Choose a version.");
  const extra = obj(v.additional);
  if (extra) {
    const version = str(extra.version);
    const weight = Number(extra.weight);
    if (!/^\d+$/.test(version) || version === a.version) throw bad("Choose a different, published version for the weighted alias.");
    if (!(weight > 0 && weight < 1)) throw bad("The weight must be between 0% and 100%.");
    a.additional = { version, weight };
  }
  return a;
}
