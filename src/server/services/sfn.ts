import "server-only";
import { AttachRolePolicyCommand, CreatePolicyCommand, CreateRoleCommand } from "@aws-sdk/client-iam";
import { CreateLogGroupCommand } from "@aws-sdk/client-cloudwatch-logs";
import {
  CreateStateMachineAliasCommand,
  CreateStateMachineCommand,
  DeleteStateMachineAliasCommand,
  DeleteStateMachineCommand,
  DeleteStateMachineVersionCommand,
  DescribeExecutionCommand,
  DescribeStateMachineAliasCommand,
  DescribeStateMachineCommand,
  DescribeStateMachineForExecutionCommand,
  GetExecutionHistoryCommand,
  ListExecutionsCommand,
  ListStateMachineAliasesCommand,
  ListStateMachinesCommand,
  ListStateMachineVersionsCommand,
  ListTagsForResourceCommand,
  PublishStateMachineVersionCommand,
  RedriveExecutionCommand,
  StartExecutionCommand,
  StopExecutionCommand,
  TagResourceCommand,
  UntagResourceCommand,
  UpdateStateMachineAliasCommand,
  UpdateStateMachineCommand,
  ValidateStateMachineDefinitionCommand,
  type HistoryEvent as SdkEvent,
  type LoggingConfiguration,
  type SFNClient,
} from "@aws-sdk/client-sfn";
import { getClient } from "@/server/aws/clients";
import type { Target } from "@/server/services/s3";
import {
  LOG_DELIVERY_ACTIONS,
  newLogGroupName,
  taskPermissions,
  versionNumberOf,
  XRAY_ACTIONS,
  type AliasDetails,
  type AliasForm,
  type Diagnostic,
  type ExecutionDetails,
  type ExecutionStatus,
  type ExecutionSummary,
  type ExecutionView,
  type HistoryEvent,
  type LogLevel,
  type MachineForm,
  type MachineType,
  type StateMachineDetails,
  type StateMachineSummary,
  type Tag,
  type VersionDetails,
} from "@/lib/sfn";

const ACCOUNT = "000000000000";
const sfn = (t: Target): Promise<SFNClient> => getClient("sfn", t.port, t.region);
const iso = (d?: Date) => d?.toISOString();

// ---------- State machines ----------

export async function listStateMachines(t: Target): Promise<StateMachineSummary[]> {
  const client = await sfn(t);
  const out: StateMachineSummary[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(new ListStateMachinesCommand({ nextToken: token }));
    for (const m of page.stateMachines ?? []) out.push({ name: m.name!, arn: m.stateMachineArn!, type: (m.type ?? "STANDARD") as MachineType, createdAt: iso(m.creationDate) });
    token = page.nextToken;
  } while (token);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getStateMachine(t: Target, arn: string): Promise<StateMachineDetails> {
  const client = await sfn(t);
  const [m, tags] = await Promise.all([client.send(new DescribeStateMachineCommand({ stateMachineArn: arn })), client.send(new ListTagsForResourceCommand({ resourceArn: arn }))]);
  return {
    name: m.name!,
    arn: m.stateMachineArn!,
    type: (m.type ?? "STANDARD") as MachineType,
    createdAt: iso(m.creationDate),
    status: m.status ?? "ACTIVE",
    roleArn: m.roleArn ?? "",
    definition: m.definition ?? "",
    description: m.description,
    revisionId: m.revisionId,
    logLevel: (m.loggingConfiguration?.level ?? "OFF") as LogLevel,
    includeExecutionData: m.loggingConfiguration?.includeExecutionData ?? false,
    logGroupArn: m.loggingConfiguration?.destinations?.[0]?.cloudWatchLogsLogGroup?.logGroupArn,
    tracing: m.tracingConfiguration?.enabled ?? false,
    tags: (tags.tags ?? []).map((x) => ({ key: x.key!, value: x.value ?? "" })),
  };
}

export async function validateDefinition(t: Target, definition: string, type: MachineType): Promise<Diagnostic[]> {
  const client = await sfn(t);
  const r = await client.send(new ValidateStateMachineDefinitionCommand({ definition, type }));
  return (r.diagnostics ?? []).map((d) => ({ severity: d.severity ?? "ERROR", code: d.code ?? "", message: d.message ?? "", location: d.location }));
}

const suffix = () => Math.random().toString(36).slice(2, 10);
const policyId = () => crypto.randomUUID();
const doc = (statements: object[]) => JSON.stringify({ Version: "2012-10-17", Statement: statements });

/**
 * The console's "Create new role": a role Step Functions can assume, with a scoped policy
 * for each service the definition calls, and policies for logging and X-Ray when they're on.
 */
async function createExecutionRole(t: Target, f: MachineForm): Promise<string> {
  const iam = await getClient("iam", t.port, t.region);
  const name = `StepFunctions-${f.name}-role-${suffix()}`.slice(0, 64);
  const { Role } = await iam.send(
    new CreateRoleCommand({
      RoleName: name,
      Path: "/service-role/",
      AssumeRolePolicyDocument: doc([{ Effect: "Allow", Principal: { Service: "states.amazonaws.com" }, Action: "sts:AssumeRole" }]),
    }),
  );
  const policies: { name: string; statements: object[] }[] = taskPermissions(f.definition, t.region, ACCOUNT).map((p) => ({
    name: p.service === "lambda" ? "LambdaInvokeScopeAccessPolicy" : `${p.service.charAt(0).toUpperCase()}${p.service.slice(1)}ScopeAccessPolicy`,
    statements: [p.statement],
  }));
  if (f.logLevel !== "OFF") policies.push({ name: "CloudWatchLogsDeliveryFullAccessPolicy", statements: [{ Effect: "Allow", Action: LOG_DELIVERY_ACTIONS, Resource: "*" }] });
  if (f.tracing) policies.push({ name: "XRayAccessPolicy", statements: [{ Effect: "Allow", Action: XRAY_ACTIONS, Resource: ["*"] }] });
  for (const p of policies) {
    const { Policy } = await iam.send(new CreatePolicyCommand({ PolicyName: `${p.name}-${policyId()}`, Path: "/service-role/", PolicyDocument: doc(p.statements) }));
    await iam.send(new AttachRolePolicyCommand({ RoleName: name, PolicyArn: Policy!.Arn! }));
  }
  return Role!.Arn!;
}

/** The logging settings, creating the console's default log group when asked. */
async function loggingFor(t: Target, f: MachineForm): Promise<LoggingConfiguration> {
  if (f.logLevel === "OFF") return { level: "OFF", includeExecutionData: false };
  let arn = f.logGroupArn;
  if (f.logGroupMode === "new") {
    const name = newLogGroupName(f.name);
    const logs = await getClient("logs", t.port, t.region);
    try {
      await logs.send(new CreateLogGroupCommand({ logGroupName: name }));
    } catch (e) {
      if ((e as Error).name !== "ResourceAlreadyExistsException") throw e;
    }
    arn = `arn:aws:logs:${t.region}:${ACCOUNT}:log-group:${name}`;
  }
  return { level: f.logLevel, includeExecutionData: f.includeExecutionData, destinations: [{ cloudWatchLogsLogGroup: { logGroupArn: arn.endsWith(":*") ? arn : `${arn}:*` } }] };
}

export async function createStateMachine(t: Target, f: MachineForm): Promise<{ arn: string; roleArn: string }> {
  const client = await sfn(t);
  const roleArn = f.roleMode === "new" ? await createExecutionRole(t, f) : f.roleArn;
  const r = await client.send(
    new CreateStateMachineCommand({
      name: f.name,
      type: f.type,
      definition: f.definition,
      roleArn,
      loggingConfiguration: await loggingFor(t, f),
      tracingConfiguration: { enabled: f.tracing },
      publish: f.publish || undefined,
      versionDescription: f.publish && f.versionDescription ? f.versionDescription : undefined,
      tags: f.tags.length ? f.tags.map((x) => ({ key: x.key, value: x.value })) : undefined,
    }),
  );
  return { arn: r.stateMachineArn!, roleArn };
}

export async function updateStateMachine(t: Target, arn: string, f: MachineForm): Promise<{ versionArn?: string }> {
  const client = await sfn(t);
  const roleArn = f.roleMode === "new" ? await createExecutionRole(t, f) : f.roleArn;
  const r = await client.send(
    new UpdateStateMachineCommand({
      stateMachineArn: arn,
      definition: f.definition,
      roleArn,
      loggingConfiguration: await loggingFor(t, f),
      tracingConfiguration: { enabled: f.tracing },
      publish: f.publish || undefined,
      versionDescription: f.publish && f.versionDescription ? f.versionDescription : undefined,
    }),
  );
  return { versionArn: r.stateMachineVersionArn };
}

export async function deleteStateMachine(t: Target, arn: string) {
  await (await sfn(t)).send(new DeleteStateMachineCommand({ stateMachineArn: arn }));
}

export async function setTags(t: Target, arn: string, tags: Tag[]) {
  const client = await sfn(t);
  const current = await client.send(new ListTagsForResourceCommand({ resourceArn: arn }));
  const keep = new Set(tags.map((x) => x.key));
  const remove = (current.tags ?? []).map((x) => x.key!).filter((k) => !keep.has(k));
  if (remove.length) await client.send(new UntagResourceCommand({ resourceArn: arn, tagKeys: remove }));
  if (tags.length) await client.send(new TagResourceCommand({ resourceArn: arn, tags: tags.map((x) => ({ key: x.key, value: x.value })) }));
}

// ---------- Executions ----------

export async function listExecutions(t: Target, arn: string, status?: ExecutionStatus): Promise<ExecutionSummary[]> {
  const client = await sfn(t);
  const out: ExecutionSummary[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(new ListExecutionsCommand({ stateMachineArn: arn, statusFilter: status, nextToken: token, maxResults: 1000 }));
    for (const e of page.executions ?? [])
      out.push({
        arn: e.executionArn!,
        name: e.name!,
        status: e.status as ExecutionStatus,
        startedAt: iso(e.startDate),
        stoppedAt: iso(e.stopDate),
        redriveCount: e.redriveCount ?? 0,
        versionArn: e.stateMachineVersionArn,
        aliasArn: e.stateMachineAliasArn,
      });
    token = page.nextToken;
  } while (token && out.length < 5000);
  return out.sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? ""));
}

/** Starts an execution of the state machine, or of a version or alias of it. */
export async function startExecution(t: Target, arn: string, name: string | undefined, input: string): Promise<string> {
  const r = await (await sfn(t)).send(new StartExecutionCommand({ stateMachineArn: arn, name: name || undefined, input: input.trim() ? input : "{}" }));
  return r.executionArn!;
}

export async function stopExecution(t: Target, arn: string, error: string, cause: string) {
  await (await sfn(t)).send(new StopExecutionCommand({ executionArn: arn, error: error || undefined, cause: cause || undefined }));
}

export async function redriveExecution(t: Target, arn: string) {
  await (await sfn(t)).send(new RedriveExecutionCommand({ executionArn: arn }));
}

const detailKey = (e: SdkEvent) => Object.keys(e).find((k) => k.endsWith("EventDetails") && (e as unknown as Record<string, unknown>)[k]);

export async function getExecution(t: Target, arn: string): Promise<ExecutionView> {
  const client = await sfn(t);
  const [e, machine] = await Promise.all([
    client.send(new DescribeExecutionCommand({ executionArn: arn })),
    client.send(new DescribeStateMachineForExecutionCommand({ executionArn: arn })).catch(() => undefined),
  ]);
  const events: HistoryEvent[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(new GetExecutionHistoryCommand({ executionArn: arn, nextToken: token, maxResults: 1000, includeExecutionData: true }));
    for (const ev of page.events ?? []) {
      const key = detailKey(ev);
      events.push({
        id: ev.id!,
        previousEventId: ev.previousEventId,
        type: ev.type!,
        timestamp: iso(ev.timestamp) ?? "",
        details: key ? ((ev as unknown as Record<string, unknown>)[key] as Record<string, unknown>) : undefined,
      });
    }
    token = page.nextToken;
  } while (token && events.length < 25_000);
  const execution: ExecutionDetails = {
    arn: e.executionArn!,
    name: e.name!,
    status: e.status as ExecutionStatus,
    startedAt: iso(e.startDate),
    stoppedAt: iso(e.stopDate),
    redriveCount: e.redriveCount ?? 0,
    versionArn: e.stateMachineVersionArn,
    aliasArn: e.stateMachineAliasArn,
    stateMachineArn: e.stateMachineArn!,
    input: e.input,
    output: e.output,
    error: e.error,
    cause: e.cause,
    redriveStatus: e.redriveStatus,
    redriveStatusReason: e.redriveStatusReason,
    redriveDate: iso(e.redriveDate),
  };
  let machineType: MachineType = "STANDARD";
  try {
    machineType = ((await client.send(new DescribeStateMachineCommand({ stateMachineArn: e.stateMachineArn! }))).type ?? "STANDARD") as MachineType;
  } catch {
    // The state machine may have been deleted since.
  }
  return { execution, events, definition: machine?.definition, machineType };
}

// ---------- Versions and aliases ----------

export async function listVersions(t: Target, arn: string): Promise<VersionDetails[]> {
  const client = await sfn(t);
  const r = await client.send(new ListStateMachineVersionsCommand({ stateMachineArn: arn, maxResults: 1000 }));
  const versions = await Promise.all(
    (r.stateMachineVersions ?? []).map(async (v) => {
      const d = await client.send(new DescribeStateMachineCommand({ stateMachineArn: v.stateMachineVersionArn! })).catch(() => undefined);
      return { arn: v.stateMachineVersionArn!, version: versionNumberOf(v.stateMachineVersionArn!), description: d?.description, createdAt: iso(v.creationDate) };
    }),
  );
  return versions.sort((a, b) => b.version - a.version);
}

export async function publishVersion(t: Target, arn: string, description: string): Promise<string> {
  const r = await (await sfn(t)).send(new PublishStateMachineVersionCommand({ stateMachineArn: arn, description: description || undefined }));
  return r.stateMachineVersionArn!;
}

export async function deleteVersion(t: Target, versionArn: string) {
  await (await sfn(t)).send(new DeleteStateMachineVersionCommand({ stateMachineVersionArn: versionArn }));
}

export async function listAliases(t: Target, arn: string): Promise<AliasDetails[]> {
  const client = await sfn(t);
  const r = await client.send(new ListStateMachineAliasesCommand({ stateMachineArn: arn, maxResults: 100 }));
  const aliases = await Promise.all(
    (r.stateMachineAliases ?? []).map(async (a) => {
      const d = await client.send(new DescribeStateMachineAliasCommand({ stateMachineAliasArn: a.stateMachineAliasArn! }));
      return {
        name: d.name!,
        arn: d.stateMachineAliasArn!,
        description: d.description,
        routing: (d.routingConfiguration ?? []).map((x) => ({ versionArn: x.stateMachineVersionArn!, weight: x.weight ?? 0 })),
        createdAt: iso(d.creationDate),
        updatedAt: iso(d.updateDate),
      };
    }),
  );
  return aliases.sort((a, b) => a.name.localeCompare(b.name));
}

const routing = (f: AliasForm) => f.routing.map((r) => ({ stateMachineVersionArn: r.versionArn, weight: Number(r.weight) }));

export async function createAlias(t: Target, f: AliasForm): Promise<string> {
  const r = await (await sfn(t)).send(new CreateStateMachineAliasCommand({ name: f.name, description: f.description || undefined, routingConfiguration: routing(f) }));
  return r.stateMachineAliasArn!;
}

export async function updateAlias(t: Target, aliasArn: string, f: AliasForm) {
  await (await sfn(t)).send(new UpdateStateMachineAliasCommand({ stateMachineAliasArn: aliasArn, description: f.description, routingConfiguration: routing(f) }));
}

export async function deleteAlias(t: Target, aliasArn: string) {
  await (await sfn(t)).send(new DeleteStateMachineAliasCommand({ stateMachineAliasArn: aliasArn }));
}
