import "server-only";
import {
  CancelReplayCommand,
  CreateArchiveCommand,
  CreateEventBusCommand,
  DeleteArchiveCommand,
  DeleteEventBusCommand,
  DeleteRuleCommand,
  DescribeArchiveCommand,
  DescribeEventBusCommand,
  DescribeReplayCommand,
  DescribeRuleCommand,
  DisableRuleCommand,
  EnableRuleCommand,
  ListArchivesCommand,
  ListEventBusesCommand,
  ListReplaysCommand,
  ListRulesCommand,
  ListTagsForResourceCommand,
  ListTargetsByRuleCommand,
  PutEventsCommand,
  PutPermissionCommand,
  PutRuleCommand,
  PutTargetsCommand,
  RemovePermissionCommand,
  RemoveTargetsCommand,
  StartReplayCommand,
  TagResourceCommand,
  TestEventPatternCommand,
  UntagResourceCommand,
  UpdateArchiveCommand,
  UpdateEventBusCommand,
  type EventBridgeClient,
  type Target as SdkTarget,
} from "@aws-sdk/client-eventbridge";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { AddPermissionCommand } from "@aws-sdk/client-lambda";
import { GetTopicAttributesCommand, SetTopicAttributesCommand } from "@aws-sdk/client-sns";
import { GetQueueAttributesCommand, GetQueueUrlCommand, SetQueueAttributesCommand } from "@aws-sdk/client-sqs";
import { getClient } from "@/server/aws/clients";
import type { Target } from "@/server/services/s3";
import {
  ACCOUNT,
  archiveArn,
  busArn,
  DEFAULT_BUS,
  needsGroupId,
  needsRole,
  patternFromForm,
  resourcesOf,
  ruleArn,
  scheduleExpression,
  serviceOfArn,
  utc,
  type ArchiveForm,
  type ArchiveSummary,
  type BusDetails,
  type BusForm,
  type BusSummary,
  type EventEntry,
  type ReplayForm,
  type ReplaySummary,
  type RuleDetails,
  type RuleForm,
  type RuleSummary,
  type Tag,
  type TargetDetails,
  type TargetForm,
} from "@/lib/events";

const events = (t: Target): Promise<EventBridgeClient> => getClient("events", t.port, t.region);
const iso = (d?: Date) => d?.toISOString();
const sdkTags = (tags: Tag[]) => tags.map((x) => ({ Key: x.key, Value: x.value }));

async function tagsOf(client: EventBridgeClient, arn: string): Promise<Tag[]> {
  const r = await client.send(new ListTagsForResourceCommand({ ResourceARN: arn }));
  return (r.Tags ?? []).map((x) => ({ key: x.Key!, value: x.Value ?? "" }));
}

/** Replaces a resource's tags with `tags`. */
async function setTagsOn(client: EventBridgeClient, arn: string, tags: Tag[]) {
  const current = await tagsOf(client, arn);
  const removed = current.filter((c) => !tags.some((x) => x.key === c.key)).map((c) => c.key);
  if (removed.length) await client.send(new UntagResourceCommand({ ResourceARN: arn, TagKeys: removed }));
  if (tags.length) await client.send(new TagResourceCommand({ ResourceARN: arn, Tags: sdkTags(tags) }));
}

// ---------- Event buses ----------

export async function listBuses(t: Target): Promise<BusSummary[]> {
  const client = await events(t);
  const out: BusSummary[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(new ListEventBusesCommand({ NextToken: token }));
    for (const b of page.EventBuses ?? []) out.push({ name: b.Name!, arn: b.Arn!, description: b.Description ?? "", createdAt: iso(b.CreationTime), modifiedAt: iso(b.LastModifiedTime) });
    token = page.NextToken;
  } while (token);
  return out.sort((a, b) => (a.name === DEFAULT_BUS ? -1 : b.name === DEFAULT_BUS ? 1 : a.name.localeCompare(b.name)));
}

export async function getBus(t: Target, name: string): Promise<BusDetails> {
  const client = await events(t);
  const b = await client.send(new DescribeEventBusCommand({ Name: name }));
  return {
    name: b.Name!,
    arn: b.Arn!,
    description: b.Description ?? "",
    createdAt: iso(b.CreationTime),
    modifiedAt: iso(b.LastModifiedTime),
    policy: b.Policy ?? "",
    tags: await tagsOf(client, b.Arn!),
  };
}

export async function createBus(t: Target, f: BusForm) {
  const client = await events(t);
  const r = await client.send(new CreateEventBusCommand({ Name: f.name, Description: f.description || undefined, Tags: f.tags.length ? sdkTags(f.tags) : undefined }));
  if (f.policy.trim()) await client.send(new PutPermissionCommand({ EventBusName: f.name, Policy: f.policy }));
  return { arn: r.EventBusArn };
}

export async function updateBus(t: Target, name: string, description: string) {
  await (await events(t)).send(new UpdateEventBusCommand({ Name: name, Description: description }));
}

/** Resource-based policy: an empty one removes every permission. */
export async function setBusPolicy(t: Target, name: string, policy: string) {
  const client = await events(t);
  if (policy.trim()) await client.send(new PutPermissionCommand({ EventBusName: name, Policy: policy }));
  else await client.send(new RemovePermissionCommand({ EventBusName: name, RemoveAllPermissions: true }));
}

export async function setBusTags(t: Target, name: string, tags: Tag[]) {
  await setTagsOn(await events(t), busArn(name, t.region), tags);
}

export async function deleteBus(t: Target, name: string) {
  await (await events(t)).send(new DeleteEventBusCommand({ Name: name }));
}

// ---------- Rules ----------

export async function listRules(t: Target, bus: string): Promise<RuleSummary[]> {
  const client = await events(t);
  const out: RuleSummary[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(new ListRulesCommand({ EventBusName: bus, NextToken: token }));
    for (const r of page.Rules ?? [])
      out.push({
        name: r.Name!,
        arn: r.Arn!,
        bus: r.EventBusName ?? bus,
        description: r.Description ?? "",
        state: r.State ?? "ENABLED",
        eventPattern: r.EventPattern,
        scheduleExpression: r.ScheduleExpression,
        managedBy: r.ManagedBy,
      });
    token = page.NextToken;
  } while (token);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function targetDetails(x: SdkTarget): TargetDetails {
  return {
    id: x.Id!,
    arn: x.Arn!,
    roleArn: x.RoleArn,
    input: x.Input,
    inputPath: x.InputPath,
    inputTransformer: x.InputTransformer ? { pathsMap: x.InputTransformer.InputPathsMap ?? {}, template: x.InputTransformer.InputTemplate ?? "" } : undefined,
    retry: x.RetryPolicy ? { maximumAgeSeconds: x.RetryPolicy.MaximumEventAgeInSeconds, maximumAttempts: x.RetryPolicy.MaximumRetryAttempts } : undefined,
    deadLetterArn: x.DeadLetterConfig?.Arn,
    messageGroupId: x.SqsParameters?.MessageGroupId,
  };
}

async function targetsOf(client: EventBridgeClient, bus: string, name: string): Promise<SdkTarget[]> {
  const out: SdkTarget[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(new ListTargetsByRuleCommand({ Rule: name, EventBusName: bus, NextToken: token }));
    out.push(...(page.Targets ?? []));
    token = page.NextToken;
  } while (token);
  return out;
}

export async function getRule(t: Target, bus: string, name: string): Promise<RuleDetails> {
  const client = await events(t);
  const r = await client.send(new DescribeRuleCommand({ Name: name, EventBusName: bus }));
  const [targets, tags] = await Promise.all([targetsOf(client, bus, name), tagsOf(client, r.Arn!)]);
  return {
    name: r.Name!,
    arn: r.Arn!,
    bus: r.EventBusName ?? bus,
    description: r.Description ?? "",
    state: r.State ?? "ENABLED",
    eventPattern: r.EventPattern,
    scheduleExpression: r.ScheduleExpression,
    managedBy: r.ManagedBy,
    createdBy: r.CreatedBy,
    targets: targets.map(targetDetails),
    tags,
  };
}

// The console adds the permission each target needs for this rule, so the rule works as soon as it's saved.

const statementId = (rule: string, bus: string) => `events-${bus === DEFAULT_BUS ? "" : `${bus}-`}${rule}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 100);

function withStatement(policyText: string | undefined, resource: string, statement: Record<string, unknown>): string | null {
  const policy = policyText ? JSON.parse(policyText) : { Version: "2012-10-17", Id: `${resource}/SQSDefaultPolicy`, Statement: [] };
  policy.Statement = Array.isArray(policy.Statement) ? policy.Statement : policy.Statement ? [policy.Statement] : [];
  if (policy.Statement.some((s: { Sid?: string }) => s.Sid === statement.Sid)) return null;
  policy.Statement.push(statement);
  return JSON.stringify(policy);
}

async function allowQueue(t: Target, queueArn: string, rule: string, sid: string) {
  const sqs = await getClient("sqs", t.port, t.region);
  const name = queueArn.split(":").pop()!;
  const { QueueUrl } = await sqs.send(new GetQueueUrlCommand({ QueueName: name, QueueOwnerAWSAccountId: queueArn.split(":")[4] }));
  const { Attributes } = await sqs.send(new GetQueueAttributesCommand({ QueueUrl, AttributeNames: ["Policy"] }));
  const policy = withStatement(Attributes?.Policy, queueArn, {
    Sid: sid,
    Effect: "Allow",
    Principal: { Service: "events.amazonaws.com" },
    Action: "sqs:SendMessage",
    Resource: queueArn,
    Condition: { ArnEquals: { "aws:SourceArn": rule } },
  });
  if (policy) await sqs.send(new SetQueueAttributesCommand({ QueueUrl, Attributes: { Policy: policy } }));
}

async function allowTopic(t: Target, topicArn: string, rule: string, sid: string) {
  const sns = await getClient("sns", t.port, t.region);
  const { Attributes } = await sns.send(new GetTopicAttributesCommand({ TopicArn: topicArn }));
  const policy = withStatement(Attributes?.Policy, topicArn, {
    Sid: sid,
    Effect: "Allow",
    Principal: { Service: "events.amazonaws.com" },
    Action: "sns:Publish",
    Resource: topicArn,
    Condition: { ArnEquals: { "aws:SourceArn": rule } },
  });
  if (policy) await sns.send(new SetTopicAttributesCommand({ TopicArn: topicArn, AttributeName: "Policy", AttributeValue: policy }));
}

async function allowFunction(t: Target, functionArn: string, rule: string, sid: string) {
  const lambda = await getClient("lambda", t.port, t.region);
  try {
    await lambda.send(new AddPermissionCommand({ FunctionName: functionArn, StatementId: sid, Action: "lambda:InvokeFunction", Principal: "events.amazonaws.com", SourceArn: rule }));
  } catch (e) {
    if ((e as Error).name !== "ResourceConflictException") throw e;
  }
}

/** "Create a new role for this specific resource": a role EventBridge assumes to reach the target. */
async function createTargetRole(t: Target, f: TargetForm, index: number): Promise<string> {
  const iam = await getClient("iam", t.port, t.region);
  const kind = f.kind === "bus" ? "Event_Bus" : "Step_Functions";
  const name = `Amazon_EventBridge_Invoke_${kind}_${Date.now()}${index}`;
  await iam.send(
    new CreateRoleCommand({
      RoleName: name,
      Path: "/service-role/",
      AssumeRolePolicyDocument: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: { Service: "events.amazonaws.com" }, Action: "sts:AssumeRole" }] }),
    }),
  );
  const action = f.kind === "bus" ? "events:PutEvents" : "states:StartExecution";
  await iam.send(
    new PutRolePolicyCommand({
      RoleName: name,
      PolicyName: name.replace("Amazon_EventBridge_Invoke", "Invoke"),
      PolicyDocument: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Action: action, Resource: f.arn }] }),
    }),
  );
  return `arn:aws:iam::${ACCOUNT}:role/service-role/${name}`;
}

function sdkTarget(f: TargetForm, id: string, roleArn?: string): SdkTarget {
  const base: SdkTarget = { Id: id, Arn: f.arn, RoleArn: needsRole(f) ? roleArn : undefined };
  if (needsGroupId(f)) base.SqsParameters = { MessageGroupId: f.messageGroupId.trim() };
  // Event bus targets take the matched event as it is: no input changes, retries or dead-letter queue.
  if (f.kind === "bus") return base;
  if (f.input.mode === "path") base.InputPath = f.input.path;
  if (f.input.mode === "constant") base.Input = JSON.stringify(JSON.parse(f.input.constant));
  if (f.input.mode === "transformer") base.InputTransformer = { InputPathsMap: JSON.parse(f.input.pathsMap), InputTemplate: f.input.template };
  base.RetryPolicy = { MaximumEventAgeInSeconds: Number(f.retry.hours) * 3600 + Number(f.retry.minutes) * 60, MaximumRetryAttempts: Number(f.retry.attempts) };
  if (f.dlq.enabled) base.DeadLetterConfig = { Arn: f.dlq.arn };
  return base;
}

/** Create rule or Edit rule: PutRule, then the targets (with their permissions), then tags. */
export async function saveRule(t: Target, f: RuleForm, creating: boolean) {
  const client = await events(t);
  const arn = ruleArn(f.bus, f.name, t.region);
  const pattern = f.type === "pattern" ? patternFromForm(f.pattern) : undefined;
  await client.send(
    new PutRuleCommand({
      Name: f.name,
      EventBusName: f.bus,
      Description: f.description,
      State: f.enabled ? "ENABLED" : "DISABLED",
      EventPattern: pattern ? JSON.stringify(JSON.parse(pattern)) : undefined,
      ScheduleExpression: f.type === "schedule" ? scheduleExpression(f.schedule) : undefined,
      Tags: creating && f.tags.length ? sdkTags(f.tags) : undefined,
    }),
  );
  const sid = statementId(f.name, f.bus);
  const targets: SdkTarget[] = [];
  for (const [i, target] of f.targets.entries()) {
    const role = needsRole(target) ? (target.role.mode === "existing" ? target.role.arn : await createTargetRole(t, target, i)) : undefined;
    const service = serviceOfArn(target.arn);
    if (service === "lambda") await allowFunction(t, target.arn, arn, sid);
    if (service === "sqs") await allowQueue(t, target.arn, arn, sid);
    if (service === "sns") await allowTopic(t, target.arn, arn, sid);
    if (target.kind === "service" && target.dlq.enabled) await allowQueue(t, target.dlq.arn, arn, sid);
    targets.push(sdkTarget(target, target.id || `Id${Date.now().toString(36)}${i}`, role));
  }
  if (!creating) {
    const keep = new Set(targets.map((x) => x.Id));
    const removed = (await targetsOf(client, f.bus, f.name)).filter((x) => !keep.has(x.Id)).map((x) => x.Id!);
    if (removed.length) await client.send(new RemoveTargetsCommand({ Rule: f.name, EventBusName: f.bus, Ids: removed }));
  }
  const r = await client.send(new PutTargetsCommand({ Rule: f.name, EventBusName: f.bus, Targets: targets }));
  if (r.FailedEntryCount) throw Object.assign(new Error(r.FailedEntries?.map((x) => `${x.TargetId}: ${x.ErrorMessage}`).join("; ")), { name: "ValidationException" });
  if (!creating) await setTagsOn(client, arn, f.tags);
  return { arn };
}

export async function setRuleState(t: Target, bus: string, name: string, enabled: boolean) {
  const client = await events(t);
  await client.send(enabled ? new EnableRuleCommand({ Name: name, EventBusName: bus }) : new DisableRuleCommand({ Name: name, EventBusName: bus }));
}

/** A rule with targets can't be deleted, so the console removes them first. */
export async function deleteRule(t: Target, bus: string, name: string) {
  const client = await events(t);
  const ids = (await targetsOf(client, bus, name)).map((x) => x.Id!);
  for (let i = 0; i < ids.length; i += 100) await client.send(new RemoveTargetsCommand({ Rule: name, EventBusName: bus, Ids: ids.slice(i, i + 100) }));
  await client.send(new DeleteRuleCommand({ Name: name, EventBusName: bus }));
}

export async function setRuleTags(t: Target, bus: string, name: string, tags: Tag[]) {
  await setTagsOn(await events(t), ruleArn(bus, name, t.region), tags);
}

export async function testPattern(t: Target, pattern: string, event: string) {
  const r = await (await events(t)).send(new TestEventPatternCommand({ EventPattern: pattern, Event: event }));
  return { matched: !!r.Result };
}

// ---------- Send events ----------

export async function putEvents(t: Target, entries: EventEntry[]) {
  const r = await (await events(t)).send(
    new PutEventsCommand({
      Entries: entries.map((e) => ({
        EventBusName: e.bus,
        Source: e.source.trim(),
        DetailType: e.detailType.trim(),
        Detail: JSON.stringify(JSON.parse(e.detail)),
        Resources: resourcesOf(e).length ? resourcesOf(e) : undefined,
      })),
    }),
  );
  return { failed: r.FailedEntryCount ?? 0, entries: (r.Entries ?? []).map((x) => ({ eventId: x.EventId, errorCode: x.ErrorCode, errorMessage: x.ErrorMessage })) };
}

// ---------- Archives ----------

function archive(a: {
  ArchiveName?: string;
  ArchiveArn?: string;
  EventSourceArn?: string;
  Description?: string;
  State?: string;
  StateReason?: string;
  RetentionDays?: number;
  EventCount?: number;
  SizeBytes?: number;
  EventPattern?: string;
  CreationTime?: Date;
}): ArchiveSummary {
  return {
    name: a.ArchiveName!,
    arn: a.ArchiveArn,
    sourceArn: a.EventSourceArn ?? "",
    description: a.Description ?? "",
    state: a.State ?? "",
    stateReason: a.StateReason,
    retentionDays: a.RetentionDays ?? 0,
    eventCount: a.EventCount ?? 0,
    sizeBytes: a.SizeBytes ?? 0,
    eventPattern: a.EventPattern,
    createdAt: iso(a.CreationTime),
  };
}

export async function listArchives(t: Target, sourceArn?: string): Promise<ArchiveSummary[]> {
  const client = await events(t);
  const out: ArchiveSummary[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(new ListArchivesCommand({ EventSourceArn: sourceArn, NextToken: token }));
    out.push(...(page.Archives ?? []).map(archive));
    token = page.NextToken;
  } while (token);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getArchive(t: Target, name: string): Promise<ArchiveSummary> {
  return archive(await (await events(t)).send(new DescribeArchiveCommand({ ArchiveName: name })));
}

export async function createArchive(t: Target, f: ArchiveForm) {
  await (await events(t)).send(
    new CreateArchiveCommand({
      ArchiveName: f.name,
      EventSourceArn: f.source,
      Description: f.description || undefined,
      RetentionDays: f.retention === "days" ? Number(f.days) : 0,
      EventPattern: f.filter ? JSON.stringify(JSON.parse(f.pattern)) : undefined,
    }),
  );
}

/** The source can't change. An empty pattern archives every event. */
export async function updateArchive(t: Target, f: ArchiveForm) {
  await (await events(t)).send(
    new UpdateArchiveCommand({
      ArchiveName: f.name,
      Description: f.description,
      RetentionDays: f.retention === "days" ? Number(f.days) : 0,
      EventPattern: f.filter ? JSON.stringify(JSON.parse(f.pattern)) : "",
    }),
  );
}

export async function deleteArchive(t: Target, name: string) {
  await (await events(t)).send(new DeleteArchiveCommand({ ArchiveName: name }));
}

// ---------- Replays ----------

function replay(r: {
  ReplayName?: string;
  ReplayArn?: string;
  EventSourceArn?: string;
  Description?: string;
  State?: string;
  StateReason?: string;
  Destination?: { Arn?: string; FilterArns?: string[] };
  EventStartTime?: Date;
  EventEndTime?: Date;
  EventLastReplayedTime?: Date;
  ReplayStartTime?: Date;
  ReplayEndTime?: Date;
}): ReplaySummary {
  return {
    name: r.ReplayName!,
    arn: r.ReplayArn,
    archiveArn: r.EventSourceArn ?? "",
    description: r.Description ?? "",
    state: r.State ?? "",
    stateReason: r.StateReason,
    destination: r.Destination?.Arn,
    ruleArns: r.Destination?.FilterArns ?? [],
    eventStart: iso(r.EventStartTime),
    eventEnd: iso(r.EventEndTime),
    lastReplayed: iso(r.EventLastReplayedTime),
    replayStart: iso(r.ReplayStartTime),
    replayEnd: iso(r.ReplayEndTime),
  };
}

export async function listReplays(t: Target): Promise<ReplaySummary[]> {
  const client = await events(t);
  const out: ReplaySummary[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(new ListReplaysCommand({ NextToken: token }));
    out.push(...(page.Replays ?? []).map(replay));
    token = page.NextToken;
  } while (token);
  return out.sort((a, b) => (b.replayStart ?? "").localeCompare(a.replayStart ?? ""));
}

export async function getReplay(t: Target, name: string): Promise<ReplaySummary> {
  return replay(await (await events(t)).send(new DescribeReplayCommand({ ReplayName: name })));
}

/** Events go back to the bus the archive came from. */
export async function startReplay(t: Target, f: ReplayForm) {
  const client = await events(t);
  const a = await client.send(new DescribeArchiveCommand({ ArchiveName: f.archive }));
  await client.send(
    new StartReplayCommand({
      ReplayName: f.name,
      Description: f.description || undefined,
      EventSourceArn: a.ArchiveArn ?? archiveArn(f.archive, t.region),
      EventStartTime: utc(f.start),
      EventEndTime: utc(f.end),
      Destination: { Arn: a.EventSourceArn!, FilterArns: f.allRules ? undefined : f.rules },
    }),
  );
}

export async function cancelReplay(t: Target, name: string) {
  await (await events(t)).send(new CancelReplayCommand({ ReplayName: name }));
}
