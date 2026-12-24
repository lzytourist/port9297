import "server-only";
import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  DeleteLogGroupCommand,
  DeleteLogStreamCommand,
  DeleteRetentionPolicyCommand,
  DescribeLogGroupsCommand,
  DescribeLogStreamsCommand,
  FilterLogEventsCommand,
  GetLogEventsCommand,
  GetQueryResultsCommand,
  PutRetentionPolicyCommand,
  StartQueryCommand,
  type CloudWatchLogsClient,
} from "@aws-sdk/client-cloudwatch-logs";
import { RETENTION_DAYS } from "@/lib/logs";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { Target } from "@/server/services/s3";

const logs = (t: Target): Promise<CloudWatchLogsClient> => getClient("logs", t.port, t.region);

export async function listLogGroups(t: Target) {
  const client = await logs(t);
  const groups = [];
  let nextToken: string | undefined;
  do {
    const page = await client.send(new DescribeLogGroupsCommand({ nextToken }));
    groups.push(...(page.logGroups ?? []));
    nextToken = page.nextToken;
  } while (nextToken);
  return groups.map((g) => ({
    name: g.logGroupName!,
    arn: g.arn,
    retentionDays: g.retentionInDays,
    storedBytes: g.storedBytes,
    createdAt: g.creationTime ? new Date(g.creationTime).toISOString() : undefined,
  }));
}

export async function getLogGroup(t: Target, name: string) {
  const { logGroups = [] } = await (await logs(t)).send(new DescribeLogGroupsCommand({ logGroupNamePrefix: name }));
  const group = logGroups.find((g) => g.logGroupName === name);
  if (!group) throw new HttpError(404, "ResourceNotFoundException", `The log group ${name} does not exist.`);
  return {
    name,
    arn: group.arn,
    retentionDays: group.retentionInDays,
    storedBytes: group.storedBytes,
    createdAt: group.creationTime ? new Date(group.creationTime).toISOString() : undefined,
  };
}

export async function createLogGroup(t: Target, name: string, retentionDays?: number) {
  const client = await logs(t);
  await client.send(new CreateLogGroupCommand({ logGroupName: name }));
  if (retentionDays) await client.send(new PutRetentionPolicyCommand({ logGroupName: name, retentionInDays: retentionDays }));
}

/** Sets retention; undefined means "Never expire". */
export async function setRetention(t: Target, name: string, retentionDays?: number) {
  const client = await logs(t);
  if (retentionDays) await client.send(new PutRetentionPolicyCommand({ logGroupName: name, retentionInDays: retentionDays }));
  else await client.send(new DeleteRetentionPolicyCommand({ logGroupName: name }));
}

export async function deleteLogGroup(t: Target, name: string) {
  await (await logs(t)).send(new DeleteLogGroupCommand({ logGroupName: name }));
}

/** Streams of a group, most recent first, one page at a time. */
export async function listLogStreams(t: Target, group: string, nextToken?: string) {
  const r = await (await logs(t)).send(
    new DescribeLogStreamsCommand({ logGroupName: group, orderBy: "LastEventTime", descending: true, nextToken, limit: 50 }),
  );
  const iso = (ms?: number) => (ms ? new Date(ms).toISOString() : undefined);
  return {
    streams: (r.logStreams ?? []).map((s) => ({
      name: s.logStreamName!,
      firstEventAt: iso(s.firstEventTimestamp),
      lastEventAt: iso(s.lastEventTimestamp),
      createdAt: iso(s.creationTime),
    })),
    nextToken: r.nextToken,
  };
}

export async function createLogStream(t: Target, group: string, stream: string) {
  await (await logs(t)).send(new CreateLogStreamCommand({ logGroupName: group, logStreamName: stream }));
}

export async function deleteLogStream(t: Target, group: string, stream: string) {
  await (await logs(t)).send(new DeleteLogStreamCommand({ logGroupName: group, logStreamName: stream }));
}

export interface LogEvent {
  timestamp: string;
  message: string;
  stream?: string;
  id?: string;
}

/**
 * One page of a stream's events, oldest first. Without a token it starts at the newest
 * events (as the console does); `backwardToken` then pages to older ones.
 */
export async function getLogEvents(t: Target, group: string, stream: string, token?: string) {
  const r = await (await logs(t)).send(
    new GetLogEventsCommand({
      logGroupName: group,
      logStreamName: stream,
      nextToken: token,
      limit: 100,
      startFromHead: token ? undefined : false,
    }),
  );
  return {
    events: (r.events ?? []).map((e) => ({
      timestamp: new Date(e.timestamp ?? 0).toISOString(),
      message: e.message ?? "",
    })),
    forwardToken: r.nextForwardToken,
    backwardToken: r.nextBackwardToken,
  };
}

/** Searches every stream of a group with a filter pattern. */
export async function filterLogEvents(
  t: Target,
  group: string,
  input: { pattern?: string; startTime?: number; nextToken?: string },
) {
  const r = await (await logs(t)).send(
    new FilterLogEventsCommand({
      logGroupName: group,
      filterPattern: input.pattern || undefined,
      startTime: input.startTime,
      nextToken: input.nextToken,
      limit: 100,
    }),
  );
  return {
    events: (r.events ?? []).map((e) => ({
      id: e.eventId,
      stream: e.logStreamName,
      timestamp: new Date(e.timestamp ?? 0).toISOString(),
      message: e.message ?? "",
    })),
    nextToken: r.nextToken,
  };
}

/** Runs a Logs Insights query and waits (up to 30 s) for it to finish. */
export async function runInsightsQuery(
  t: Target,
  input: { groups: string[]; query: string; startTime: number; endTime: number },
) {
  const client = await logs(t);
  const { queryId } = await client.send(
    new StartQueryCommand({
      logGroupNames: input.groups,
      queryString: input.query,
      startTime: input.startTime,
      endTime: input.endTime,
      limit: 1000,
    }),
  );
  const deadline = Date.now() + 30_000;
  for (;;) {
    const r = await client.send(new GetQueryResultsCommand({ queryId }));
    if (r.status !== "Running" && r.status !== "Scheduled") {
      const rows = (r.results ?? []).map((row) =>
        Object.fromEntries(row.filter((f) => f.field !== "@ptr").map((f) => [f.field!, f.value ?? ""])),
      );
      return {
        status: r.status,
        rows,
        statistics: r.statistics
          ? { recordsMatched: r.statistics.recordsMatched, recordsScanned: r.statistics.recordsScanned }
          : undefined,
      };
    }
    if (Date.now() > deadline) throw new HttpError(504, "QueryTimeout", "The query took longer than 30 seconds.");
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

// ---------- Validation ----------

export function logGroupParam(value: unknown): string {
  if (typeof value !== "string" || !/^[.\-_/#A-Za-z0-9]{1,512}$/.test(value)) {
    throw new HttpError(400, "InvalidLogGroupName", "Log group names use letters, numbers and . - _ / #, up to 512 characters.");
  }
  return value;
}

export function logStreamParam(value: unknown): string {
  if (typeof value !== "string" || value.length < 1 || value.length > 512 || /[:*]/.test(value)) {
    throw new HttpError(400, "InvalidLogStreamName", "Log stream names are 1 to 512 characters and can't contain : or *.");
  }
  return value;
}

export function retentionParam(value: unknown): number | undefined {
  if (value === undefined || value === null || value === 0) return undefined;
  if (typeof value !== "number" || !RETENTION_DAYS.includes(value)) {
    throw new HttpError(400, "InvalidRetention", "Choose one of the retention periods CloudWatch Logs supports.");
  }
  return value;
}
