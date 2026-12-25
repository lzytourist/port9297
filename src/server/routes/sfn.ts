import "server-only";
import { aliasError, configError, definitionError, inputError, nameError, tagsError, type AliasForm, type ExecutionStatus, type LogLevel, type MachineForm, type Tag } from "@/lib/sfn";
import { HttpError } from "@/server/http";
import { obj } from "@/server/routes/sqs";

export { obj };
const bad = (message: string) => new HttpError(400, "ValidationException", message);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const arr = (v: unknown) => (Array.isArray(v) ? v : []);
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);
const check = <T>(value: T, problem: string | null): T => {
  if (problem) throw bad(problem);
  return value;
};

/** A required ARN query parameter. */
export function arnParam(request: Request, key = "arn", what = "a state machine"): string {
  const v = new URL(request.url).searchParams.get(key) ?? "";
  if (!v.startsWith("arn:") || v.length > 2048) throw bad(`Choose ${what}.`);
  return v;
}

export const tagsParam = (v: unknown): Tag[] => {
  const tags = arr(v).map((x) => ({ key: str(obj(x).key), value: str(obj(x).value) }));
  return check(tags, tagsError(tags));
};

export function definitionParam(v: unknown): string {
  const d = str(v);
  return check(d, definitionError(d));
}

export function machineParam(v: unknown, editing: boolean): MachineForm {
  const x = obj(v);
  const f: MachineForm = {
    name: str(x.name),
    type: oneOf(x.type, ["STANDARD", "EXPRESS"] as const, "STANDARD"),
    definition: definitionParam(x.definition),
    roleMode: oneOf(x.roleMode, ["new", "existing"] as const, "existing"),
    roleArn: str(x.roleArn),
    logLevel: oneOf<LogLevel>(x.logLevel, ["OFF", "ALL", "ERROR", "FATAL"], "OFF"),
    includeExecutionData: x.includeExecutionData === true,
    logGroupMode: oneOf(x.logGroupMode, ["new", "existing"] as const, "existing"),
    logGroupArn: str(x.logGroupArn),
    tracing: x.tracing === true,
    publish: x.publish === true,
    versionDescription: str(x.versionDescription),
    tags: editing ? [] : tagsParam(x.tags),
  };
  return check(f, configError(f, editing));
}

export function startParam(v: unknown): { name: string; input: string } {
  const x = obj(v);
  const name = str(x.name);
  const input = str(x.input);
  if (name) check(name, nameError(name, "execution name"));
  return check({ name, input }, inputError(input));
}

export const statusParam = (request: Request): ExecutionStatus | undefined => {
  const s = new URL(request.url).searchParams.get("status");
  return s && ["RUNNING", "SUCCEEDED", "FAILED", "TIMED_OUT", "ABORTED", "PENDING_REDRIVE"].includes(s) ? (s as ExecutionStatus) : undefined;
};

export function aliasParam(v: unknown, editing: boolean): AliasForm {
  const x = obj(v);
  const f: AliasForm = {
    name: str(x.name),
    description: str(x.description),
    routing: arr(x.routing).map((r) => ({ versionArn: str(obj(r).versionArn), weight: str(obj(r).weight) })),
  };
  return check(f, aliasError(f, editing));
}

export function textParam(v: unknown, label: string, max: number): string {
  const s = str(v);
  if (s.length > max) throw bad(`The ${label} can have up to ${max.toLocaleString("en-US")} characters.`);
  return s;
}
