import "server-only";
import { CreateRoleCommand, GetRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  CreatePipeCommand,
  DeletePipeCommand,
  DescribePipeCommand,
  ListPipesCommand,
  ListTagsForResourceCommand as ListPipeTagsCommand,
  StartPipeCommand,
  StopPipeCommand,
  TagResourceCommand as TagPipeCommand,
  UntagResourceCommand as UntagPipeCommand,
  UpdatePipeCommand,
  type PipeSourceParameters,
  type PipesClient,
  type RequestedPipeState,
} from "@aws-sdk/client-pipes";
import {
  CreateScheduleCommand,
  CreateScheduleGroupCommand,
  DeleteScheduleCommand,
  DeleteScheduleGroupCommand,
  GetScheduleCommand,
  GetScheduleGroupCommand,
  ListScheduleGroupsCommand,
  ListSchedulesCommand,
  ListTagsForResourceCommand as ListSchedulerTagsCommand,
  TagResourceCommand as TagSchedulerCommand,
  UntagResourceCommand as UntagSchedulerCommand,
  UpdateScheduleCommand,
  type ActionAfterCompletion,
  type FlexibleTimeWindowMode,
  type SchedulerClient,
  type ScheduleState,
} from "@aws-sdk/client-scheduler";
import type {
  ConnectableResourceGroup,
  FlexibleWindowMode,
  PipeItem,
  ScheduleGroupItem,
  ScheduleItem,
  TagPair,
} from "@/lib/scheduler-pipes";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import { listFirehoseStreamsDetailed } from "@/server/services/firehose";
import { listRoles } from "@/server/services/iam";
import { listDataStreams } from "@/server/services/kinesis";
import { listFunctions } from "@/server/services/lambda";
import { listEventBuses, listQueues, listTableStreams, listTopics } from "@/server/services/lambda-extras";
import { listStateMachines } from "@/server/services/sfn";

type Target = { port: number; region: string };

const scheduler = (t: Target): Promise<SchedulerClient> => getClient("scheduler", t.port, t.region);
const pipes = (t: Target): Promise<PipesClient> => getClient("pipes", t.port, t.region);
const iso = (d?: Date) => (d ? d.toISOString() : undefined);

export const DEFAULT_EB_EXEC_ROLE = "Port9297EventBridgeExecRole";

export async function ensureEventBridgeExecutionRole(
  t: Target,
  roleName = DEFAULT_EB_EXEC_ROLE,
): Promise<string> {
  const iam = await getClient("iam", t.port, t.region);
  try {
    const existing = await iam.send(new GetRoleCommand({ RoleName: roleName }));
    if (existing.Role?.Arn) return existing.Role.Arn;
  } catch {
    // create below
  }
  const created = await iam.send(
    new CreateRoleCommand({
      RoleName: roleName,
      Description: "Execution role created by Port9297 for EventBridge Scheduler and Pipes.",
      AssumeRolePolicyDocument: JSON.stringify({
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Principal: { Service: ["scheduler.amazonaws.com", "pipes.amazonaws.com"] },
            Action: "sts:AssumeRole",
          },
        ],
      }),
    }),
  );
  await iam
    .send(
      new PutRolePolicyCommand({
        RoleName: roleName,
        PolicyName: "Port9297EventBridgeTargets",
        PolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: [
            {
              Effect: "Allow",
              Action: [
                "sqs:*",
                "sns:*",
                "lambda:*",
                "states:*",
                "events:*",
                "kinesis:*",
                "firehose:*",
                "dynamodb:*",
                "logs:*",
              ],
              Resource: "*",
            },
          ],
        }),
      }),
    )
    .catch(() => {});
  return created.Role?.Arn ?? `arn:aws:iam::000000000000:role/${roleName}`;
}

export async function listConnectableResources(t: Target): Promise<ConnectableResourceGroup> {
  const [queues, topics, functions, stateMachines, eventBuses, kinesisStreams, dynamoStreams, firehoseStreams, roles] =
    await Promise.all([
      listQueues(t).catch(() => []),
      listTopics(t).catch(() => []),
      listFunctions(t).catch(() => []),
      listStateMachines(t).catch(() => []),
      listEventBuses(t).catch(() => []),
      listDataStreams(t).catch(() => []),
      listTableStreams(t).catch(() => []),
      listFirehoseStreamsDetailed(t).catch(() => []),
      listRoles(t).catch(() => []),
    ]);

  return {
    queues,
    topics,
    functions: functions.map((f) => ({ name: f.name, arn: f.arn })),
    stateMachines: stateMachines.map((s) => ({ name: s.name, arn: s.arn })),
    eventBuses,
    kinesisStreams: kinesisStreams.map((k) => ({ name: k.name, arn: k.arn })),
    dynamoStreams,
    firehoseStreams: firehoseStreams.map((f) => ({ name: f.name, arn: f.arn })),
    roles: roles.map((r) => ({ name: r.name, arn: r.arn })),
  };
}

// ---------- EventBridge Scheduler: Schedule Groups ----------

async function readSchedulerTags(client: SchedulerClient, arn: string): Promise<TagPair[]> {
  try {
    const res = await client.send(new ListSchedulerTagsCommand({ ResourceArn: arn }));
    return (res.Tags ?? [])
      .filter((t) => Boolean(t.Key))
      .map((t) => ({ key: t.Key!, value: t.Value ?? "" }))
      .sort((a, b) => a.key.localeCompare(b.key));
  } catch {
    return [];
  }
}

export async function listScheduleGroups(t: Target): Promise<ScheduleGroupItem[]> {
  const client = await scheduler(t);
  const raw: { name: string; arn: string; state: string; createdAt?: string; lastModifiedAt?: string }[] = [];
  let nextToken: string | undefined;
  for (;;) {
    const res = await client.send(new ListScheduleGroupsCommand(nextToken ? { NextToken: nextToken } : {}));
    for (const g of res.ScheduleGroups ?? []) {
      if (!g.Name) continue;
      raw.push({
        name: g.Name,
        arn: g.Arn ?? "",
        state: g.State ?? "ACTIVE",
        createdAt: iso(g.CreationDate),
        lastModifiedAt: iso(g.LastModificationDate),
      });
    }
    if (!res.NextToken) break;
    nextToken = res.NextToken;
  }
  const enriched = await Promise.all(
    raw.map(async (g) => ({
      ...g,
      tags: g.arn ? await readSchedulerTags(client, g.arn) : [],
    })),
  );
  return enriched.sort((a, b) => (a.name === "default" ? -1 : b.name === "default" ? 1 : a.name.localeCompare(b.name)));
}

export async function createScheduleGroup(
  t: Target,
  input: { name: string; tags?: TagPair[] },
): Promise<ScheduleGroupItem> {
  const client = await scheduler(t);
  const name = input.name.trim();
  const res = await client.send(
    new CreateScheduleGroupCommand({
      Name: name,
      ...(input.tags?.length
        ? { Tags: input.tags.map((tag) => ({ Key: tag.key, Value: tag.value })) }
        : {}),
    }),
  );
  const got = await client.send(new GetScheduleGroupCommand({ Name: name })).catch(() => null);
  const arn = got?.Arn ?? res.ScheduleGroupArn ?? "";
  return {
    name,
    arn,
    state: got?.State ?? "ACTIVE",
    createdAt: iso(got?.CreationDate),
    lastModifiedAt: iso(got?.LastModificationDate),
    tags: arn ? await readSchedulerTags(client, arn) : [],
  };
}

export async function updateScheduleGroupTags(t: Target, arn: string, tags: TagPair[]): Promise<TagPair[]> {
  const client = await scheduler(t);
  const existing = await readSchedulerTags(client, arn);
  const nextKeys = new Set(tags.map((x) => x.key));
  const toRemove = existing.filter((x) => !nextKeys.has(x.key)).map((x) => x.key);
  if (toRemove.length > 0) {
    await client.send(new UntagSchedulerCommand({ ResourceArn: arn, TagKeys: toRemove }));
  }
  if (tags.length > 0) {
    await client.send(
      new TagSchedulerCommand({
        ResourceArn: arn,
        Tags: tags.map((x) => ({ Key: x.key, Value: x.value })),
      }),
    );
  }
  return readSchedulerTags(client, arn);
}

export async function deleteScheduleGroup(t: Target, name: string): Promise<void> {
  const client = await scheduler(t);
  await client.send(new DeleteScheduleGroupCommand({ Name: name }));
}

// ---------- EventBridge Scheduler: Schedules ----------

export async function getSchedule(t: Target, name: string, groupName = "default"): Promise<ScheduleItem> {
  const client = await scheduler(t);
  let res;
  try {
    res = await client.send(new GetScheduleCommand({ Name: name, GroupName: groupName }));
  } catch (err) {
    if ((err as { name?: string }).name === "ResourceNotFoundException") {
      throw new HttpError(404, "ResourceNotFoundException", `Schedule '${groupName}/${name}' not found.`);
    }
    throw err;
  }
  return {
    name: res.Name ?? name,
    arn: res.Arn ?? "",
    groupName: res.GroupName ?? groupName,
    description: res.Description || undefined,
    state: res.State ?? "ENABLED",
    scheduleExpression: res.ScheduleExpression ?? "",
    scheduleExpressionTimezone: res.ScheduleExpressionTimezone ?? "UTC",
    flexibleWindowMode: (res.FlexibleTimeWindow?.Mode === "FLEXIBLE" ? "FLEXIBLE" : "OFF") as FlexibleWindowMode,
    flexibleWindowMinutes: res.FlexibleTimeWindow?.MaximumWindowInMinutes,
    actionAfterCompletion: res.ActionAfterCompletion === "DELETE" ? "DELETE" : "NONE",
    startDate: iso(res.StartDate),
    endDate: iso(res.EndDate),
    targetArn: res.Target?.Arn ?? "",
    targetRoleArn: res.Target?.RoleArn ?? "",
    targetInput: res.Target?.Input,
    deadLetterArn: res.Target?.DeadLetterConfig?.Arn,
    maximumRetryAttempts: res.Target?.RetryPolicy?.MaximumRetryAttempts,
    maximumEventAgeSeconds: res.Target?.RetryPolicy?.MaximumEventAgeInSeconds,
    sqsMessageGroupId: res.Target?.SqsParameters?.MessageGroupId,
    createdAt: iso(res.CreationDate),
    lastModifiedAt: iso(res.LastModificationDate),
  };
}

export async function listSchedules(t: Target, groupName?: string): Promise<ScheduleItem[]> {
  const client = await scheduler(t);
  const refs: { name: string; groupName: string }[] = [];
  let nextToken: string | undefined;
  for (;;) {
    const res = await client.send(
      new ListSchedulesCommand({
        ...(groupName?.trim() ? { GroupName: groupName.trim() } : {}),
        ...(nextToken ? { NextToken: nextToken } : {}),
      }),
    );
    for (const s of res.Schedules ?? []) {
      if (s.Name) refs.push({ name: s.Name, groupName: s.GroupName ?? "default" });
    }
    if (!res.NextToken) break;
    nextToken = res.NextToken;
  }
  const full = await Promise.all(refs.map((r) => getSchedule(t, r.name, r.groupName).catch(() => null)));
  return full
    .filter((x): x is ScheduleItem => x !== null)
    .sort((a, b) => a.groupName.localeCompare(b.groupName) || a.name.localeCompare(b.name));
}

export async function countSchedules(t: Target): Promise<number> {
  const client = await scheduler(t);
  const res = await client.send(new ListSchedulesCommand({}));
  return (res.Schedules ?? []).length;
}

export interface ScheduleUpsertInput {
  name: string;
  groupName?: string;
  description?: string;
  state?: "ENABLED" | "DISABLED";
  scheduleExpression: string;
  scheduleExpressionTimezone?: string;
  flexibleWindowMode: FlexibleWindowMode;
  flexibleWindowMinutes?: number;
  actionAfterCompletion?: "NONE" | "DELETE";
  targetArn: string;
  targetRoleArn?: string;
  targetInput?: string;
  deadLetterArn?: string;
  maximumRetryAttempts?: number;
  maximumEventAgeSeconds?: number;
  sqsMessageGroupId?: string;
}

function buildScheduleTarget(input: ScheduleUpsertInput, roleArn: string) {
  return {
    Arn: input.targetArn.trim(),
    RoleArn: roleArn,
    ...(input.targetInput?.trim() ? { Input: input.targetInput } : {}),
    ...(input.deadLetterArn?.trim() ? { DeadLetterConfig: { Arn: input.deadLetterArn.trim() } } : {}),
    ...(input.maximumRetryAttempts !== undefined || input.maximumEventAgeSeconds !== undefined
      ? {
          RetryPolicy: {
            ...(input.maximumRetryAttempts !== undefined
              ? { MaximumRetryAttempts: input.maximumRetryAttempts }
              : {}),
            ...(input.maximumEventAgeSeconds !== undefined
              ? { MaximumEventAgeInSeconds: input.maximumEventAgeSeconds }
              : {}),
          },
        }
      : {}),
    ...(input.targetArn.trim().endsWith(".fifo")
      ? { SqsParameters: { MessageGroupId: input.sqsMessageGroupId?.trim() || "default" } }
      : {}),
  };
}

export async function createSchedule(t: Target, input: ScheduleUpsertInput): Promise<ScheduleItem> {
  const client = await scheduler(t);
  const name = input.name.trim();
  const groupName = input.groupName?.trim() || "default";
  const roleArn = input.targetRoleArn?.trim() || (await ensureEventBridgeExecutionRole(t));

  await client.send(
    new CreateScheduleCommand({
      Name: name,
      GroupName: groupName,
      ...(input.description?.trim() ? { Description: input.description.trim() } : {}),
      State: (input.state ?? "ENABLED") as ScheduleState,
      ScheduleExpression: input.scheduleExpression.trim(),
      ScheduleExpressionTimezone: input.scheduleExpressionTimezone?.trim() || "UTC",
      FlexibleTimeWindow: {
        Mode: input.flexibleWindowMode as FlexibleTimeWindowMode,
        ...(input.flexibleWindowMode === "FLEXIBLE"
          ? { MaximumWindowInMinutes: input.flexibleWindowMinutes ?? 15 }
          : {}),
      },
      ActionAfterCompletion: (input.actionAfterCompletion ?? "NONE") as ActionAfterCompletion,
      Target: buildScheduleTarget(input, roleArn),
    }),
  );
  return getSchedule(t, name, groupName);
}

export async function updateSchedule(t: Target, input: ScheduleUpsertInput): Promise<ScheduleItem> {
  const client = await scheduler(t);
  const name = input.name.trim();
  const groupName = input.groupName?.trim() || "default";
  const roleArn = input.targetRoleArn?.trim() || (await ensureEventBridgeExecutionRole(t));

  await client.send(
    new UpdateScheduleCommand({
      Name: name,
      GroupName: groupName,
      ...(input.description !== undefined ? { Description: input.description.trim() } : {}),
      State: (input.state ?? "ENABLED") as ScheduleState,
      ScheduleExpression: input.scheduleExpression.trim(),
      ScheduleExpressionTimezone: input.scheduleExpressionTimezone?.trim() || "UTC",
      FlexibleTimeWindow: {
        Mode: input.flexibleWindowMode as FlexibleTimeWindowMode,
        ...(input.flexibleWindowMode === "FLEXIBLE"
          ? { MaximumWindowInMinutes: input.flexibleWindowMinutes ?? 15 }
          : {}),
      },
      ActionAfterCompletion: (input.actionAfterCompletion ?? "NONE") as ActionAfterCompletion,
      Target: buildScheduleTarget(input, roleArn),
    }),
  );
  return getSchedule(t, name, groupName);
}

export async function setScheduleEnabled(
  t: Target,
  name: string,
  groupName: string,
  enabled: boolean,
): Promise<ScheduleItem> {
  const current = await getSchedule(t, name, groupName);
  return updateSchedule(t, {
    ...current,
    state: enabled ? "ENABLED" : "DISABLED",
  });
}

export async function deleteSchedule(t: Target, name: string, groupName = "default"): Promise<void> {
  const client = await scheduler(t);
  await client.send(new DeleteScheduleCommand({ Name: name, GroupName: groupName }));
}

// ---------- EventBridge Pipes ----------

function tagsRecordToPairs(rec?: Record<string, string>): TagPair[] {
  return Object.entries(rec ?? {})
    .map(([key, value]) => ({ key, value: value ?? "" }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

function buildPipeSourceParams(
  sourceArn: string,
  batchSize?: number,
  startingPosition?: string,
  filterPatterns?: string[],
): PipeSourceParameters {
  const params: PipeSourceParameters = {};
  const cleanFilters = (filterPatterns ?? []).map((p) => p.trim()).filter(Boolean);
  if (cleanFilters.length > 0) {
    params.FilterCriteria = { Filters: cleanFilters.map((Pattern) => ({ Pattern })) };
  }
  const pos = startingPosition === "TRIM_HORIZON" ? "TRIM_HORIZON" : "LATEST";
  if (sourceArn.includes(":sqs:")) {
    params.SqsQueueParameters = { BatchSize: batchSize ?? 1 };
  } else if (sourceArn.includes(":kinesis:")) {
    params.KinesisStreamParameters = { StartingPosition: pos, BatchSize: batchSize ?? 10 };
  } else if (sourceArn.includes(":dynamodb:")) {
    params.DynamoDBStreamParameters = { StartingPosition: pos, BatchSize: batchSize ?? 10 };
  }
  return params;
}

export async function getPipe(t: Target, name: string): Promise<PipeItem> {
  const client = await pipes(t);
  let res;
  try {
    res = await client.send(new DescribePipeCommand({ Name: name }));
  } catch (err) {
    if ((err as { name?: string }).name === "NotFoundException") {
      throw new HttpError(404, "NotFoundException", `Pipe '${name}' not found.`);
    }
    throw err;
  }
  const sp = res.SourceParameters;
  const batchSize =
    sp?.SqsQueueParameters?.BatchSize ??
    sp?.KinesisStreamParameters?.BatchSize ??
    sp?.DynamoDBStreamParameters?.BatchSize;
  const startingPosition =
    sp?.KinesisStreamParameters?.StartingPosition ?? sp?.DynamoDBStreamParameters?.StartingPosition;

  let tags = tagsRecordToPairs(res.Tags);
  if (tags.length === 0 && res.Arn) {
    const tagRes = await client.send(new ListPipeTagsCommand({ resourceArn: res.Arn })).catch(() => null);
    if (tagRes?.tags) tags = tagsRecordToPairs(tagRes.tags);
  }

  return {
    name: res.Name ?? name,
    arn: res.Arn ?? "",
    description: res.Description || undefined,
    desiredState: res.DesiredState ?? "RUNNING",
    currentState: res.CurrentState ?? "CREATING",
    stateReason: res.StateReason || undefined,
    sourceArn: res.Source ?? "",
    enrichmentArn: res.Enrichment || undefined,
    targetArn: res.Target ?? "",
    roleArn: res.RoleArn ?? "",
    batchSize,
    startingPosition,
    filterPatterns: (sp?.FilterCriteria?.Filters ?? []).map((f) => f.Pattern ?? "").filter(Boolean),
    targetInputTemplate: res.TargetParameters?.InputTemplate || undefined,
    createdAt: iso(res.CreationTime),
    lastModifiedAt: iso(res.LastModifiedTime),
    tags,
  };
}

export async function listPipes(t: Target): Promise<PipeItem[]> {
  const client = await pipes(t);
  const names: string[] = [];
  let nextToken: string | undefined;
  for (;;) {
    const res = await client.send(new ListPipesCommand(nextToken ? { NextToken: nextToken } : {}));
    for (const p of res.Pipes ?? []) {
      if (p.Name) names.push(p.Name);
    }
    if (!res.NextToken) break;
    nextToken = res.NextToken;
  }
  const full = await Promise.all(names.map((n) => getPipe(t, n).catch(() => null)));
  return full
    .filter((x): x is PipeItem => x !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function countPipes(t: Target): Promise<number> {
  const client = await pipes(t);
  const res = await client.send(new ListPipesCommand({}));
  return (res.Pipes ?? []).length;
}

export interface PipeUpsertInput {
  name: string;
  description?: string;
  desiredState?: "RUNNING" | "STOPPED";
  sourceArn: string;
  enrichmentArn?: string;
  targetArn: string;
  roleArn?: string;
  batchSize?: number;
  startingPosition?: "TRIM_HORIZON" | "LATEST";
  filterPatterns?: string[];
  targetInputTemplate?: string;
  tags?: TagPair[];
}

export async function createPipe(t: Target, input: PipeUpsertInput): Promise<PipeItem> {
  const client = await pipes(t);
  const name = input.name.trim();
  const roleArn = input.roleArn?.trim() || (await ensureEventBridgeExecutionRole(t));
  const tagsRec: Record<string, string> = {};
  for (const tag of input.tags ?? []) {
    if (tag.key.trim()) tagsRec[tag.key.trim()] = tag.value;
  }

  await client.send(
    new CreatePipeCommand({
      Name: name,
      ...(input.description?.trim() ? { Description: input.description.trim() } : {}),
      DesiredState: (input.desiredState ?? "RUNNING") as RequestedPipeState,
      RoleArn: roleArn,
      Source: input.sourceArn.trim(),
      SourceParameters: buildPipeSourceParams(
        input.sourceArn.trim(),
        input.batchSize,
        input.startingPosition,
        input.filterPatterns,
      ),
      ...(input.enrichmentArn?.trim() ? { Enrichment: input.enrichmentArn.trim() } : {}),
      Target: input.targetArn.trim(),
      ...(input.targetInputTemplate?.trim() || input.targetArn.trim().endsWith(".fifo")
        ? {
            TargetParameters: {
              ...(input.targetInputTemplate?.trim() ? { InputTemplate: input.targetInputTemplate } : {}),
              ...(input.targetArn.trim().endsWith(".fifo")
                ? { SqsQueueParameters: { MessageGroupId: "default" } }
                : {}),
            },
          }
        : {}),
      ...(Object.keys(tagsRec).length ? { Tags: tagsRec } : {}),
    }),
  );
  return getPipe(t, name);
}

export async function updatePipe(t: Target, input: PipeUpsertInput): Promise<PipeItem> {
  const client = await pipes(t);
  const name = input.name.trim();
  const roleArn = input.roleArn?.trim() || (await ensureEventBridgeExecutionRole(t));

  await client.send(
    new UpdatePipeCommand({
      Name: name,
      ...(input.description !== undefined ? { Description: input.description.trim() } : {}),
      ...(input.desiredState ? { DesiredState: input.desiredState as RequestedPipeState } : {}),
      RoleArn: roleArn,
      SourceParameters: buildPipeSourceParams(
        input.sourceArn.trim(),
        input.batchSize,
        input.startingPosition,
        input.filterPatterns,
      ),
      ...(input.enrichmentArn !== undefined ? { Enrichment: input.enrichmentArn.trim() } : {}),
      Target: input.targetArn.trim(),
      ...(input.targetInputTemplate !== undefined
        ? {
            TargetParameters: input.targetInputTemplate.trim()
              ? { InputTemplate: input.targetInputTemplate }
              : {},
          }
        : {}),
    }),
  );
  return getPipe(t, name);
}

export async function startPipe(t: Target, name: string): Promise<PipeItem> {
  const client = await pipes(t);
  await client.send(new StartPipeCommand({ Name: name }));
  return getPipe(t, name);
}

export async function stopPipe(t: Target, name: string): Promise<PipeItem> {
  const client = await pipes(t);
  await client.send(new StopPipeCommand({ Name: name }));
  return getPipe(t, name);
}

export async function updatePipeTags(t: Target, arn: string, tags: TagPair[]): Promise<TagPair[]> {
  const client = await pipes(t);
  const existingRes = await client.send(new ListPipeTagsCommand({ resourceArn: arn })).catch(() => null);
  const existingKeys = Object.keys(existingRes?.tags ?? {});
  const nextKeys = new Set(tags.map((x) => x.key));
  const toRemove = existingKeys.filter((k) => !nextKeys.has(k));
  if (toRemove.length > 0) {
    await client.send(new UntagPipeCommand({ resourceArn: arn, tagKeys: toRemove }));
  }
  if (tags.length > 0) {
    const rec: Record<string, string> = {};
    for (const tag of tags) rec[tag.key] = tag.value;
    await client.send(new TagPipeCommand({ resourceArn: arn, tags: rec }));
  }
  const after = await client.send(new ListPipeTagsCommand({ resourceArn: arn })).catch(() => null);
  return tagsRecordToPairs(after?.tags);
}

export async function deletePipe(t: Target, name: string): Promise<void> {
  const client = await pipes(t);
  await client.send(new DeletePipeCommand({ Name: name }));
}
