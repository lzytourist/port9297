/** Step Functions: shapes and checks shared by the console pages and the server routes. */

export type MachineType = "STANDARD" | "EXPRESS";
export type LogLevel = "OFF" | "ALL" | "ERROR" | "FATAL";
export type ExecutionStatus = "RUNNING" | "SUCCEEDED" | "FAILED" | "TIMED_OUT" | "ABORTED" | "PENDING_REDRIVE";
export interface Tag {
  key: string;
  value: string;
}

export interface StateMachineSummary {
  name: string;
  arn: string;
  type: MachineType;
  createdAt?: string;
}

export interface StateMachineDetails extends StateMachineSummary {
  status: string;
  roleArn: string;
  definition: string;
  description?: string;
  revisionId?: string;
  logLevel: LogLevel;
  includeExecutionData: boolean;
  logGroupArn?: string;
  tracing: boolean;
  tags: Tag[];
}

export interface ExecutionSummary {
  arn: string;
  name: string;
  status: ExecutionStatus;
  startedAt?: string;
  stoppedAt?: string;
  redriveCount: number;
  versionArn?: string;
  aliasArn?: string;
}

export interface ExecutionDetails extends ExecutionSummary {
  stateMachineArn: string;
  input?: string;
  output?: string;
  error?: string;
  cause?: string;
  redriveStatus?: string;
  redriveStatusReason?: string;
  redriveDate?: string;
}

export interface HistoryEvent {
  id: number;
  previousEventId?: number;
  type: string;
  timestamp: string;
  /** The event's details object (the *EventDetails member), when it has one. */
  details?: Record<string, unknown>;
}

export interface ExecutionView {
  execution: ExecutionDetails;
  events: HistoryEvent[];
  /** The definition the execution ran. */
  definition?: string;
  machineType: MachineType;
}

export interface VersionDetails {
  arn: string;
  version: number;
  description?: string;
  createdAt?: string;
}

export interface AliasDetails {
  name: string;
  arn: string;
  description?: string;
  routing: { versionArn: string; weight: number }[];
  createdAt?: string;
  updatedAt?: string;
}

export interface Diagnostic {
  severity: string;
  code: string;
  message: string;
  location?: string;
}

// ---------- Links ----------

export const machineHref = (arn: string, tab?: string) => `/stepfunctions/state-machine?arn=${encodeURIComponent(arn)}${tab ? `&tab=${tab}` : ""}`;
export const executionHref = (arn: string) => `/stepfunctions/execution?arn=${encodeURIComponent(arn)}`;
export const editHref = (arn: string) => `/stepfunctions/edit?arn=${encodeURIComponent(arn)}`;
export const machineNameOf = (arn: string) => arn.split(":")[6] ?? arn;
/** The state machine ARN a version or alias ARN belongs to. */
export const baseMachineArn = (arn: string) => arn.split(":").slice(0, 7).join(":");
export const versionNumberOf = (arn: string) => Number(arn.split(":")[7]);
export const roleNameOf = (arn: string) => arn.split("/").pop() ?? arn;
export const isTerminal = (s: ExecutionStatus) => s !== "RUNNING" && s !== "PENDING_REDRIVE";

// ---------- Names ----------

const BAD_NAME = /[\s<>{}[\]?*"#%\\^|~`$&,;:/\u0000-\u001f\u007f-\u009f]/;

/** State machine, execution and alias names: up to 80 characters, without whitespace or special characters. */
export function nameError(name: string, what = "name"): string | null {
  if (!name) return `Enter a ${what}.`;
  if (name.length > 80) return `The ${what} can have up to 80 characters.`;
  if (BAD_NAME.test(name)) return `The ${what} can't contain whitespace, brackets, wildcards, control characters or any of " # % \\ ^ | ~ \` $ & , ; : /.`;
  return null;
}

// ---------- Definitions ----------

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** Quick checks before asking the service to validate: JSON, StartAt and States. */
export function definitionError(text: string): string | null {
  if (!text.trim()) return "Enter a definition.";
  if (text.length > 1024 * 1024) return "A definition can be up to 1 MB.";
  let d: unknown;
  try {
    d = JSON.parse(text);
  } catch (e) {
    return `The definition isn't valid JSON: ${(e as Error).message}`;
  }
  if (!isObj(d)) return "The definition must be a JSON object.";
  if (typeof d.StartAt !== "string" || !d.StartAt) return "The definition needs a StartAt field naming the first state.";
  if (!isObj(d.States) || !Object.keys(d.States).length) return "The definition needs a States object with at least one state.";
  if (!(d.StartAt in d.States)) return `StartAt names "${d.StartAt}", which isn't in States.`;
  return null;
}

/** Execution input: empty, or a JSON value. */
export function inputError(text: string): string | null {
  if (!text.trim()) return null;
  if (text.length > 256 * 1024) return "The input can be up to 256 KB.";
  try {
    JSON.parse(text);
    return null;
  } catch (e) {
    return `The input isn't valid JSON: ${(e as Error).message}`;
  }
}

export interface StateInfo {
  name: string;
  type: string;
  /** The task's Lambda function or service action. */
  resource?: string;
  next: string[];
  /** Nesting depth: 0 for top-level states, 1 inside a Parallel branch or a Map. */
  depth: number;
}

function nested(s: Json): Json[] {
  const out: Json[] = [];
  if (Array.isArray(s.Branches)) for (const b of s.Branches) if (isObj(b)) out.push(b);
  for (const k of ["ItemProcessor", "Iterator"]) if (isObj(s[k])) out.push(s[k] as Json);
  return out;
}

/** Every state in the definition, in definition order, with nested states after their parent. */
export function statesOf(text: string): StateInfo[] {
  let d: unknown;
  try {
    d = JSON.parse(text);
  } catch {
    return [];
  }
  const out: StateInfo[] = [];
  const walk = (machine: Json, depth: number) => {
    if (!isObj(machine.States)) return;
    for (const [name, raw] of Object.entries(machine.States)) {
      if (!isObj(raw)) continue;
      const next = [raw.Next, raw.Default, ...(Array.isArray(raw.Choices) ? raw.Choices.map((c) => (isObj(c) ? c.Next : undefined)) : []), ...(Array.isArray(raw.Catch) ? raw.Catch.map((c) => (isObj(c) ? c.Next : undefined)) : [])].filter(
        (x): x is string => typeof x === "string",
      );
      out.push({ name, type: String(raw.Type ?? ""), resource: taskResource(raw), next: [...new Set(next)], depth });
      for (const n of nested(raw)) walk(n, depth + 1);
    }
  };
  if (isObj(d)) walk(d, 0);
  return out;
}

function params(s: Json): Json {
  return isObj(s.Arguments) ? s.Arguments : isObj(s.Parameters) ? s.Parameters : {};
}

/** A Task state's target, shortened: the Lambda function, or the service action. */
function taskResource(s: Json): string | undefined {
  if (s.Type !== "Task" || typeof s.Resource !== "string") return undefined;
  const r = s.Resource;
  if (r.startsWith("arn:aws:lambda:")) return r;
  const m = r.match(/^arn:aws:states:::(.+)$/);
  if (!m) return r;
  const fn = params(s).FunctionName;
  return m[1].startsWith("lambda:invoke") && typeof fn === "string" ? fn : m[1];
}

export interface PolicyStatement {
  Effect: "Allow";
  Action: string[];
  Resource: string[];
}

const pascal = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function lambdaArn(fn: string, region: string, account: string) {
  if (fn.startsWith("arn:")) return fn.split(":").slice(0, 7).join(":");
  const [name] = fn.split(":");
  return `arn:aws:lambda:${region}:${account}:function:${name}`;
}

/**
 * What the state machine's tasks call, as IAM statements: the permissions the console's
 * "Create new role" gives the new role. Unknown resources get "*".
 */
export function taskPermissions(text: string, region: string, account: string): { service: string; statement: PolicyStatement }[] {
  let d: unknown;
  try {
    d = JSON.parse(text);
  } catch {
    return [];
  }
  const by = new Map<string, { actions: Set<string>; resources: Set<string> }>();
  const add = (service: string, action: string, resource: string) => {
    const e = by.get(service) ?? { actions: new Set(), resources: new Set() };
    e.actions.add(action);
    e.resources.add(resource);
    by.set(service, e);
  };
  const walk = (machine: Json) => {
    if (!isObj(machine.States)) return;
    for (const s of Object.values(machine.States)) {
      if (!isObj(s)) continue;
      for (const n of nested(s)) walk(n);
      if (s.Type !== "Task" || typeof s.Resource !== "string") continue;
      const r = s.Resource;
      const p = params(s);
      const str = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : undefined);
      if (r.startsWith("arn:aws:lambda:")) {
        const fn = lambdaArn(r, region, account);
        add("lambda", "lambda:InvokeFunction", fn);
        add("lambda", "lambda:InvokeFunction", `${fn}:*`);
        continue;
      }
      const m = r.match(/^arn:aws:states:::(?:aws-sdk:)?([a-z0-9-]+):([A-Za-z0-9]+)/);
      if (!m) continue;
      const [, service, action] = m;
      if (service === "lambda" && action === "invoke") {
        const fn = str("FunctionName");
        const arn = fn ? lambdaArn(fn, region, account) : "*";
        add("lambda", "lambda:InvokeFunction", arn);
        if (arn !== "*") add("lambda", "lambda:InvokeFunction", `${arn}:*`);
      } else if (service === "sqs") {
        const url = str("QueueUrl");
        const name = url?.split("/").pop();
        add("sqs", `sqs:${pascal(action)}`, name ? `arn:aws:sqs:${region}:${account}:${name}` : "*");
      } else if (service === "sns") {
        add("sns", `sns:${pascal(action)}`, str("TopicArn") ?? "*");
      } else if (service === "dynamodb") {
        const table = str("TableName");
        add("dynamodb", `dynamodb:${pascal(action)}`, table ? `arn:aws:dynamodb:${region}:${account}:table/${table}` : "*");
      } else if (service === "states" && action === "startExecution") {
        add("states", "states:StartExecution", str("StateMachineArn") ?? "*");
      } else if (service === "events") {
        add("events", `events:${pascal(action)}`, `arn:aws:events:${region}:${account}:event-bus/${str("EventBusName") ?? "default"}`);
      } else {
        add(service, `${service}:${pascal(action)}`, "*");
      }
    }
  };
  if (isObj(d)) walk(d);
  return [...by].map(([service, e]) => ({
    service,
    statement: { Effect: "Allow", Action: [...e.actions].sort(), Resource: e.resources.has("*") ? ["*"] : [...e.resources] },
  }));
}

/** The policies the console attaches to a role it creates, for logging and tracing. */
export const LOG_DELIVERY_ACTIONS = [
  "logs:CreateLogDelivery",
  "logs:CreateLogStream",
  "logs:GetLogDelivery",
  "logs:UpdateLogDelivery",
  "logs:DeleteLogDelivery",
  "logs:ListLogDeliveries",
  "logs:PutLogEvents",
  "logs:PutResourcePolicy",
  "logs:DescribeResourcePolicies",
  "logs:DescribeLogGroups",
];
export const XRAY_ACTIONS = ["xray:PutTraceSegments", "xray:PutTelemetryRecords", "xray:GetSamplingRules", "xray:GetSamplingTargets"];

// ---------- Templates ----------

export interface Template {
  id: string;
  name: string;
  description: string;
  definition: (lambdaArn?: string) => object;
}

export const TEMPLATES: Template[] = [
  {
    id: "blank",
    name: "Blank",
    description: "Start with a single Pass state and write your own workflow.",
    definition: () => ({ Comment: "A description of my state machine", StartAt: "Pass", States: { Pass: { Type: "Pass", End: true } } }),
  },
  {
    id: "flow",
    name: "Flow states",
    description: "Pass, Choice, Wait, Parallel, Succeed and Fail states, with no other services. Start it with {\"count\": 3}.",
    definition: () => ({
      Comment: "Shows the flow states",
      StartAt: "Add a greeting",
      States: {
        "Add a greeting": { Type: "Pass", Result: { text: "hello" }, ResultPath: "$.greeting", Next: "Is count positive?" },
        "Is count positive?": {
          Type: "Choice",
          Choices: [{ Variable: "$.count", NumericGreaterThan: 0, Next: "Wait a second" }],
          Default: "Count not positive",
        },
        "Wait a second": { Type: "Wait", Seconds: 1, Next: "Run in parallel" },
        "Run in parallel": {
          Type: "Parallel",
          Branches: [
            { StartAt: "Left", States: { Left: { Type: "Pass", Result: "left", End: true } } },
            { StartAt: "Right", States: { Right: { Type: "Pass", Result: "right", End: true } } },
          ],
          ResultPath: "$.branches",
          Next: "Done",
        },
        Done: { Type: "Succeed" },
        "Count not positive": { Type: "Fail", Error: "CountNotPositive", Cause: "count must be greater than 0" },
      },
    }),
  },
  {
    id: "lambda",
    name: "Invoke a Lambda function",
    description: "A Task state calls a Lambda function, retrying when Lambda throttles, and fails with the function's error.",
    definition: (fn = "arn:aws:lambda:us-east-1:000000000000:function:my-function") => ({
      Comment: "Invokes a Lambda function",
      StartAt: "Lambda Invoke",
      States: {
        "Lambda Invoke": {
          Type: "Task",
          Resource: "arn:aws:states:::lambda:invoke",
          Parameters: { FunctionName: fn, "Payload.$": "$" },
          OutputPath: "$.Payload",
          Retry: [{ ErrorEquals: ["Lambda.TooManyRequestsException", "Lambda.ServiceException"], IntervalSeconds: 1, MaxAttempts: 3, BackoffRate: 2 }],
          End: true,
        },
      },
    }),
  },
];

// ---------- The editor's Config ----------

export interface MachineForm {
  name: string;
  type: MachineType;
  definition: string;
  roleMode: "new" | "existing";
  roleArn: string;
  logLevel: LogLevel;
  includeExecutionData: boolean;
  logGroupMode: "new" | "existing";
  logGroupArn: string;
  tracing: boolean;
  publish: boolean;
  versionDescription: string;
  tags: Tag[];
}

export const defaultMachine = (definition = JSON.stringify(TEMPLATES[0].definition(), null, 2)): MachineForm => ({
  name: "",
  type: "STANDARD",
  definition,
  roleMode: "new",
  roleArn: "",
  logLevel: "OFF",
  includeExecutionData: false,
  logGroupMode: "new",
  logGroupArn: "",
  tracing: false,
  publish: false,
  versionDescription: "",
  tags: [],
});

export function machineFormFrom(m: StateMachineDetails): MachineForm {
  let definition = m.definition;
  try {
    definition = JSON.stringify(JSON.parse(m.definition), null, 2);
  } catch {
    // Keep the text as the service returned it.
  }
  return {
    ...defaultMachine(definition),
    name: m.name,
    type: m.type,
    roleMode: "existing",
    roleArn: m.roleArn,
    logLevel: m.logLevel,
    includeExecutionData: m.includeExecutionData,
    logGroupMode: "existing",
    logGroupArn: m.logGroupArn ?? "",
    tracing: m.tracing,
    tags: m.tags,
  };
}

/** The log group the console creates for a state machine. */
export const newLogGroupName = (machine: string) => `/aws/vendedlogs/states/${machine || "<name>"}-Logs`;

export function tagsError(tags: Tag[]): string | null {
  if (tags.length > 50) return "You can add up to 50 tags.";
  const keys = new Set<string>();
  for (const t of tags) {
    if (!t.key) return "Enter a key for each tag.";
    if (t.key.length > 128) return "A tag key can have up to 128 characters.";
    if (t.value.length > 256) return "A tag value can have up to 256 characters.";
    if (t.key.toLowerCase().startsWith("aws:")) return "Tag keys can't start with aws:.";
    if (keys.has(t.key)) return `The tag key ${t.key} is used twice.`;
    keys.add(t.key);
  }
  return null;
}

/** Problems in the Config settings; `editing` skips the name, which can't change. */
export function configError(f: MachineForm, editing: boolean): string | null {
  if (!editing) {
    const n = nameError(f.name, "state machine name");
    if (n) return n;
  }
  if (f.roleMode === "existing" && !f.roleArn) return "Choose an execution role.";
  if (f.logLevel !== "OFF" && f.logGroupMode === "existing" && !f.logGroupArn) return "Choose a log group for the logs.";
  if (f.versionDescription.length > 256) return "A version description can have up to 256 characters.";
  return tagsError(f.tags);
}

// ---------- Executions ----------

export interface StateRow {
  id: number;
  name: string;
  type: string;
  status: "Succeeded" | "Failed" | "In progress" | "Caught error" | "Cancelled";
  resource?: string;
  /** Milliseconds from the start of the execution. */
  startedAfterMs: number;
  durationMs?: number;
  input?: string;
  output?: string;
  error?: string;
  cause?: string;
}

const STATE_TYPES: Record<string, string> = { Pass: "Pass", Task: "Task", Choice: "Choice", Wait: "Wait", Succeed: "Succeed", Fail: "Fail", Parallel: "Parallel", Map: "Map" };

/** The console's Table view: one row per state the execution entered, from the event history. */
export function stateRows(events: HistoryEvent[], definition?: string): StateRow[] {
  const start = events.length ? Date.parse(events[0].timestamp) : 0;
  const resources = new Map((definition ? statesOf(definition) : []).map((s) => [s.name, s.resource]));
  const rows: StateRow[] = [];
  const open = new Map<string, StateRow>();
  for (const e of events) {
    const m = e.type.match(/^(\w+?)State(Entered|Exited|Failed|Aborted|Succeeded)$/);
    const d = e.details ?? {};
    if (m && STATE_TYPES[m[1]] && m[2] === "Entered") {
      const name = String(d.name ?? "");
      const row: StateRow = { id: e.id, name, type: STATE_TYPES[m[1]], status: "In progress", resource: resources.get(name), startedAfterMs: Date.parse(e.timestamp) - start, input: d.input as string | undefined };
      rows.push(row);
      open.set(name, row);
    } else if (m && STATE_TYPES[m[1]] && m[2] === "Exited") {
      const row = open.get(String(d.name ?? ""));
      if (row) {
        row.status = row.status === "In progress" ? "Succeeded" : row.status;
        row.output = d.output as string | undefined;
        row.durationMs = Date.parse(e.timestamp) - start - row.startedAfterMs;
        open.delete(row.name);
      }
    } else if (/(TaskFailed|LambdaFunctionFailed|TaskTimedOut|LambdaFunctionTimedOut|StateFailed)$/.test(e.type) || (m && m[2] === "Failed")) {
      const row = [...open.values()].pop();
      if (row) {
        row.status = "Failed";
        row.error = d.error as string | undefined;
        row.cause = d.cause as string | undefined;
        row.durationMs = Date.parse(e.timestamp) - start - row.startedAfterMs;
      }
    } else if (/^Execution(Failed|TimedOut|Aborted)$/.test(e.type)) {
      for (const row of open.values()) {
        if (row.status === "In progress") row.status = e.type === "ExecutionAborted" ? "Cancelled" : "Failed";
        row.durationMs ??= Date.parse(e.timestamp) - start - row.startedAfterMs;
      }
      open.clear();
    }
  }
  // A failed state whose error a Catch handled shows as caught once a later state runs.
  for (let i = 0; i < rows.length - 1; i++) if (rows[i].status === "Failed" && rows[i].durationMs !== undefined && rows.slice(i + 1).some((r) => r.status !== "Failed")) rows[i].status = "Caught error";
  return rows;
}

/** The step an event belongs to, for the Event view's Step column. */
export function eventStep(e: HistoryEvent, events: HistoryEvent[]): string | undefined {
  if (typeof e.details?.name === "string") return e.details.name;
  // Task events point back to the state's Entered event through previousEventId.
  let p = e.previousEventId;
  const byId = new Map(events.map((x) => [x.id, x]));
  for (let i = 0; p && i < 50; i++) {
    const prev = byId.get(p);
    if (!prev) return undefined;
    if (typeof prev.details?.name === "string" && /StateEntered$/.test(prev.type)) return prev.details.name;
    p = prev.previousEventId;
  }
  return undefined;
}

export function formatDuration(ms?: number): string {
  if (ms === undefined || Number.isNaN(ms)) return "-";
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 3 : 1)} s`;
  const m = Math.floor(ms / 60_000);
  return `${m} min ${Math.round((ms % 60_000) / 1000)} s`;
}

/** The console's default execution input. */
export const DEFAULT_INPUT = '{\n  "Comment": "Insert your JSON here"\n}';

/** Pretty-prints JSON text, leaving anything else as it is. */
export function pretty(text?: string): string {
  if (text === undefined) return "";
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

// ---------- Aliases ----------

export interface AliasForm {
  name: string;
  description: string;
  routing: { versionArn: string; weight: string }[];
}

export function aliasError(f: AliasForm, editing: boolean): string | null {
  if (!editing) {
    const n = nameError(f.name, "alias name");
    if (n) return n;
    if (/^\d+$/.test(f.name)) return "An alias name can't be only numbers.";
  }
  if (f.description.length > 256) return "A description can have up to 256 characters.";
  if (!f.routing.length || f.routing.length > 2) return "Route to one or two versions.";
  if (f.routing.some((r) => !r.versionArn)) return "Choose a version for each route.";
  if (f.routing.length === 2 && f.routing[0].versionArn === f.routing[1].versionArn) return "Choose two different versions.";
  const weights = f.routing.map((r) => Number(r.weight));
  if (weights.some((w) => !Number.isInteger(w) || w < 0 || w > 100)) return "Weights are whole numbers from 0 to 100.";
  if (weights.reduce((a, b) => a + b, 0) !== 100) return "The weights must add up to 100.";
  return null;
}
