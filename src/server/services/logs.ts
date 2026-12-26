import "server-only";
import {
  CancelExportTaskCommand,
  CreateExportTaskCommand,
  CreateLogAnomalyDetectorCommand,
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  DeleteDataProtectionPolicyCommand,
  DeleteIndexPolicyCommand,
  DeleteLogAnomalyDetectorCommand,
  DeleteLogGroupCommand,
  DeleteLogStreamCommand,
  DeleteMetricFilterCommand,
  DeleteQueryDefinitionCommand,
  DeleteRetentionPolicyCommand,
  DeleteSubscriptionFilterCommand,
  DeleteTransformerCommand,
  DescribeExportTasksCommand,
  DescribeFieldIndexesCommand,
  DescribeIndexPoliciesCommand,
  DescribeLogGroupsCommand,
  DescribeLogStreamsCommand,
  DescribeMetricFiltersCommand,
  DescribeQueriesCommand,
  DescribeQueryDefinitionsCommand,
  DescribeSubscriptionFiltersCommand,
  FilterLogEventsCommand,
  GetDataProtectionPolicyCommand,
  GetLogEventsCommand,
  GetLogGroupFieldsCommand,
  GetQueryResultsCommand,
  GetTransformerCommand,
  ListAnomaliesCommand,
  ListLogAnomalyDetectorsCommand,
  ListTagsForResourceCommand,
  PutDataProtectionPolicyCommand,
  PutIndexPolicyCommand,
  PutLogGroupDeletionProtectionCommand,
  PutMetricFilterCommand,
  PutQueryDefinitionCommand,
  PutRetentionPolicyCommand,
  PutSubscriptionFilterCommand,
  PutTransformerCommand,
  StartQueryCommand,
  TagResourceCommand,
  TestMetricFilterCommand,
  UntagResourceCommand,
  UpdateLogAnomalyDetectorCommand,
  type CloudWatchLogsClient,
  type LogGroup,
} from "@aws-sdk/client-cloudwatch-logs";
import {
  DeleteInsightRulesCommand,
  DescribeInsightRulesCommand,
  DisableInsightRulesCommand,
  EnableInsightRulesCommand,
  GetInsightRuleReportCommand,
  PutInsightRuleCommand,
} from "@aws-sdk/client-cloudwatch";
import { AddPermissionCommand, GetPolicyCommand } from "@aws-sdk/client-lambda";
import type {
  Anomaly,
  AnomalyDetector,
  ExportTask,
  InsightRule,
  LogClass,
  LogEvent,
  LogGroupSummary,
  LogStreamSummary,
  MetricFilter,
  QueryHistoryEntry,
  SavedQuery,
  SubscriptionFilter,
} from "@/lib/logs";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { Target } from "@/server/services/s3";

const logs = (t: Target): Promise<CloudWatchLogsClient> => getClient("logs", t.port, t.region);
const iso = (ms?: number) => (ms ? new Date(ms).toISOString() : undefined);
const ACCOUNT = "000000000000";
export const arnOf = (t: Target, name: string) => `arn:aws:logs:${t.region}:${ACCOUNT}:log-group:${name}`;

// ---------- Log groups ----------

function summarize(g: LogGroup): LogGroupSummary {
  return {
    name: g.logGroupName!,
    arn: g.logGroupArn ?? g.arn?.replace(/:\*$/, "") ?? "",
    logClass: (g.logGroupClass ?? "STANDARD") as LogClass,
    retentionDays: g.retentionInDays,
    storedBytes: g.storedBytes,
    createdAt: iso(g.creationTime),
    metricFilterCount: g.metricFilterCount ?? 0,
    kmsKeyId: g.kmsKeyId,
    dataProtection: g.dataProtectionStatus,
    deletionProtection: Boolean(g.deletionProtectionEnabled),
  };
}

export async function listLogGroups(t: Target): Promise<LogGroupSummary[]> {
  const client = await logs(t);
  const groups: LogGroup[] = [];
  let nextToken: string | undefined;
  do {
    const page = await client.send(new DescribeLogGroupsCommand({ nextToken }));
    groups.push(...(page.logGroups ?? []));
    nextToken = page.nextToken;
  } while (nextToken);
  return groups.map(summarize);
}

export async function getLogGroup(t: Target, name: string): Promise<LogGroupSummary> {
  const { logGroups = [] } = await (await logs(t)).send(new DescribeLogGroupsCommand({ logGroupNamePrefix: name }));
  const group = logGroups.find((g) => g.logGroupName === name);
  if (!group) throw new HttpError(404, "ResourceNotFoundException", `The log group ${name} does not exist.`);
  return summarize(group);
}

export interface CreateLogGroupInput {
  name: string;
  retentionDays?: number;
  logClass: LogClass;
  kmsKeyId?: string;
  deletionProtection: boolean;
  tags: { key: string; value: string }[];
}

export async function createLogGroup(t: Target, input: CreateLogGroupInput) {
  const client = await logs(t);
  await client.send(
    new CreateLogGroupCommand({
      logGroupName: input.name,
      logGroupClass: input.logClass,
      kmsKeyId: input.kmsKeyId,
      deletionProtectionEnabled: input.deletionProtection || undefined,
      tags: input.tags.length ? Object.fromEntries(input.tags.map((x) => [x.key, x.value])) : undefined,
    }),
  );
  if (input.retentionDays) await client.send(new PutRetentionPolicyCommand({ logGroupName: input.name, retentionInDays: input.retentionDays }));
}

/** Sets retention; undefined means "Never expire". */
export async function setRetention(t: Target, name: string, retentionDays?: number) {
  const client = await logs(t);
  if (retentionDays) await client.send(new PutRetentionPolicyCommand({ logGroupName: name, retentionInDays: retentionDays }));
  else await client.send(new DeleteRetentionPolicyCommand({ logGroupName: name }));
}

export async function setDeletionProtection(t: Target, name: string, enabled: boolean) {
  await (await logs(t)).send(new PutLogGroupDeletionProtectionCommand({ logGroupIdentifier: name, deletionProtectionEnabled: enabled }));
}

export async function deleteLogGroup(t: Target, name: string) {
  await (await logs(t)).send(new DeleteLogGroupCommand({ logGroupName: name }));
}

export async function getTags(t: Target, name: string) {
  const { tags = {} } = await (await logs(t)).send(new ListTagsForResourceCommand({ resourceArn: arnOf(t, name) }));
  return Object.entries(tags).map(([key, value]) => ({ key, value }));
}

export async function setTags(t: Target, name: string, tags: { key: string; value: string }[]) {
  const client = await logs(t);
  const resourceArn = arnOf(t, name);
  const current = await getTags(t, name);
  const removed = current.filter((c) => !tags.some((x) => x.key === c.key)).map((c) => c.key);
  if (removed.length) await client.send(new UntagResourceCommand({ resourceArn, tagKeys: removed }));
  const changed = tags.filter((x) => !current.some((c) => c.key === x.key && c.value === x.value));
  if (changed.length) await client.send(new TagResourceCommand({ resourceArn, tags: Object.fromEntries(changed.map((x) => [x.key, x.value])) }));
}

// ---------- Log streams and events ----------

/** Streams of a group, most recent first (or matching a name prefix), one page at a time. */
export async function listLogStreams(t: Target, group: string, input: { prefix?: string; nextToken?: string }) {
  const r = await (await logs(t)).send(
    new DescribeLogStreamsCommand(
      input.prefix
        ? { logGroupName: group, logStreamNamePrefix: input.prefix, nextToken: input.nextToken, limit: 50 }
        : { logGroupName: group, orderBy: "LastEventTime", descending: true, nextToken: input.nextToken, limit: 50 },
    ),
  );
  const streams: LogStreamSummary[] = (r.logStreams ?? []).map((s) => ({
    name: s.logStreamName!,
    firstEventAt: iso(s.firstEventTimestamp),
    lastEventAt: iso(s.lastEventTimestamp),
    createdAt: iso(s.creationTime),
  }));
  return { streams, nextToken: r.nextToken };
}

export async function createLogStream(t: Target, group: string, stream: string) {
  await (await logs(t)).send(new CreateLogStreamCommand({ logGroupName: group, logStreamName: stream }));
}

export async function deleteLogStream(t: Target, group: string, stream: string) {
  await (await logs(t)).send(new DeleteLogStreamCommand({ logGroupName: group, logStreamName: stream }));
}

export interface EventsQuery {
  startTime?: number;
  endTime?: number;
  token?: string;
  unmask?: boolean;
}

/**
 * One page of a stream's events, oldest first. Without a token or time range it starts at
 * the newest events (as the console does); `backwardToken` then pages to older ones.
 */
export async function getLogEvents(t: Target, group: string, stream: string, q: EventsQuery) {
  const r = await (await logs(t)).send(
    new GetLogEventsCommand({
      logGroupName: group,
      logStreamName: stream,
      nextToken: q.token,
      startTime: q.startTime,
      endTime: q.endTime,
      limit: 100,
      startFromHead: q.token ? undefined : false,
      unmask: q.unmask || undefined,
    }),
  );
  const events: LogEvent[] = (r.events ?? []).map((e) => ({ timestamp: new Date(e.timestamp ?? 0).toISOString(), message: e.message ?? "", ingestedAt: iso(e.ingestionTime) }));
  return { events, forwardToken: r.nextForwardToken, backwardToken: r.nextBackwardToken };
}

/** Searches a group's streams (all, or the ones named) with a filter pattern. */
export async function filterLogEvents(t: Target, group: string, q: EventsQuery & { pattern?: string; streams?: string[] }) {
  const r = await (await logs(t)).send(
    new FilterLogEventsCommand({
      logGroupName: group,
      filterPattern: q.pattern || undefined,
      logStreamNames: q.streams?.length ? q.streams : undefined,
      startTime: q.startTime,
      endTime: q.endTime,
      nextToken: q.token,
      limit: 100,
      unmask: q.unmask || undefined,
    }),
  );
  const events: LogEvent[] = (r.events ?? []).map((e) => ({
    id: e.eventId,
    stream: e.logStreamName,
    timestamp: new Date(e.timestamp ?? 0).toISOString(),
    message: e.message ?? "",
    ingestedAt: iso(e.ingestionTime),
  }));
  return { events, nextToken: r.nextToken };
}

// ---------- Metric filters ----------

export async function listMetricFilters(t: Target, group: string): Promise<MetricFilter[]> {
  const { metricFilters = [] } = await (await logs(t)).send(new DescribeMetricFiltersCommand({ logGroupName: group }));
  return metricFilters.map((f) => {
    const m = f.metricTransformations?.[0];
    return {
      name: f.filterName!,
      pattern: f.filterPattern ?? "",
      namespace: m?.metricNamespace ?? "",
      metricName: m?.metricName ?? "",
      metricValue: m?.metricValue ?? "",
      defaultValue: m?.defaultValue,
      unit: m?.unit,
      dimensions: Object.entries(m?.dimensions ?? {}).map(([key, value]) => ({ key, value })),
      createdAt: iso(f.creationTime),
    };
  });
}

export async function putMetricFilter(t: Target, group: string, f: Omit<MetricFilter, "createdAt">) {
  await (await logs(t)).send(
    new PutMetricFilterCommand({
      logGroupName: group,
      filterName: f.name,
      filterPattern: f.pattern,
      metricTransformations: [
        {
          metricNamespace: f.namespace,
          metricName: f.metricName,
          metricValue: f.metricValue,
          defaultValue: f.defaultValue,
          unit: f.unit && f.unit !== "None" ? (f.unit as never) : undefined,
          dimensions: f.dimensions.length ? Object.fromEntries(f.dimensions.map((d) => [d.key, d.value])) : undefined,
        },
      ],
    }),
  );
}

export async function deleteMetricFilter(t: Target, group: string, name: string) {
  await (await logs(t)).send(new DeleteMetricFilterCommand({ logGroupName: group, filterName: name }));
}

/** "Test pattern": which of the given messages a pattern matches, and the values it extracts. */
export async function testMetricFilter(t: Target, pattern: string, messages: string[]) {
  const { matches = [] } = await (await logs(t)).send(new TestMetricFilterCommand({ filterPattern: pattern, logEventMessages: messages }));
  return matches.map((m) => ({ eventNumber: m.eventNumber ?? 0, message: m.eventMessage ?? "", extracted: m.extractedValues ?? {} }));
}

// ---------- Subscription filters ----------

export async function listSubscriptionFilters(t: Target, group: string): Promise<SubscriptionFilter[]> {
  const { subscriptionFilters = [] } = await (await logs(t)).send(new DescribeSubscriptionFiltersCommand({ logGroupName: group }));
  return subscriptionFilters.map((f) => ({
    name: f.filterName!,
    pattern: f.filterPattern ?? "",
    destinationArn: f.destinationArn ?? "",
    roleArn: f.roleArn,
    distribution: f.distribution,
    createdAt: iso(f.creationTime),
  }));
}

export interface SubscriptionInput {
  name: string;
  pattern: string;
  destinationArn: string;
  roleArn?: string;
  distribution?: "ByLogStream" | "Random";
}

/**
 * Creates a subscription filter. For a Lambda destination it first lets CloudWatch Logs invoke
 * the function (a resource-based policy statement), as the console does.
 */
export async function putSubscriptionFilter(t: Target, group: string, input: SubscriptionInput) {
  if (input.destinationArn.includes(":lambda:")) {
    const lambda = await getClient("lambda", t.port, t.region);
    const statementId = `logs-${group.replace(/[^A-Za-z0-9-_]/g, "_")}`.slice(0, 100);
    const policy = await lambda.send(new GetPolicyCommand({ FunctionName: input.destinationArn })).catch(() => null);
    if (!policy?.Policy?.includes(`"${statementId}"`)) {
      await lambda.send(
        new AddPermissionCommand({
          FunctionName: input.destinationArn,
          StatementId: statementId,
          Action: "lambda:InvokeFunction",
          Principal: "logs.amazonaws.com",
          SourceArn: `${arnOf(t, group)}:*`,
          SourceAccount: ACCOUNT,
        }),
      );
    }
  }
  await (await logs(t)).send(
    new PutSubscriptionFilterCommand({
      logGroupName: group,
      filterName: input.name,
      filterPattern: input.pattern,
      destinationArn: input.destinationArn,
      roleArn: input.roleArn,
      distribution: input.distribution,
    }),
  );
}

export async function deleteSubscriptionFilter(t: Target, group: string, name: string) {
  await (await logs(t)).send(new DeleteSubscriptionFilterCommand({ logGroupName: group, filterName: name }));
}

// ---------- Exports to S3 ----------

export async function listExportTasks(t: Target): Promise<ExportTask[]> {
  const { exportTasks = [] } = await (await logs(t)).send(new DescribeExportTasksCommand({}));
  return exportTasks.map((e) => ({
    id: e.taskId!,
    name: e.taskName,
    group: e.logGroupName ?? "",
    from: iso(e.from),
    to: iso(e.to),
    bucket: e.destination ?? "",
    prefix: e.destinationPrefix,
    status: e.status?.code ?? "PENDING",
    message: e.status?.message,
    createdAt: iso(e.executionInfo?.creationTime),
    completedAt: iso(e.executionInfo?.completionTime),
  }));
}

export interface ExportInput {
  group: string;
  from: number;
  to: number;
  streamPrefix?: string;
  bucket: string;
  prefix?: string;
}

export async function createExportTask(t: Target, input: ExportInput) {
  const { taskId } = await (await logs(t)).send(
    new CreateExportTaskCommand({
      logGroupName: input.group,
      from: input.from,
      to: input.to,
      logStreamNamePrefix: input.streamPrefix || undefined,
      destination: input.bucket,
      destinationPrefix: input.prefix || undefined,
    }),
  );
  return { taskId };
}

export async function cancelExportTask(t: Target, id: string) {
  await (await logs(t)).send(new CancelExportTaskCommand({ taskId: id }));
}

// ---------- Data protection, field indexes, transformer ----------

export async function getDataProtectionPolicy(t: Target, group: string) {
  const r = await (await logs(t)).send(new GetDataProtectionPolicyCommand({ logGroupIdentifier: group }));
  return { document: r.policyDocument || null, updatedAt: iso(r.lastUpdatedTime) };
}

export async function putDataProtectionPolicy(t: Target, group: string, document: string) {
  await (await logs(t)).send(new PutDataProtectionPolicyCommand({ logGroupIdentifier: group, policyDocument: document }));
}

export async function deleteDataProtectionPolicy(t: Target, group: string) {
  await (await logs(t)).send(new DeleteDataProtectionPolicyCommand({ logGroupIdentifier: group }));
}

/** The group's own index policy (its field list) and every index that applies to it. */
export async function getFieldIndexes(t: Target, group: string) {
  const client = await logs(t);
  const [{ indexPolicies = [] }, { fieldIndexes = [] }] = await Promise.all([
    client.send(new DescribeIndexPoliciesCommand({ logGroupIdentifiers: [group] })),
    client.send(new DescribeFieldIndexesCommand({ logGroupIdentifiers: [group] })),
  ]);
  const own = indexPolicies.find((p) => p.source === "LOG_GROUP");
  let fields: string[] = [];
  try {
    fields = own?.policyDocument ? (JSON.parse(own.policyDocument).Fields ?? []) : [];
  } catch {
    fields = [];
  }
  return {
    fields,
    updatedAt: iso(own?.lastUpdateTime),
    indexes: fieldIndexes.map((f) => ({ name: f.fieldIndexName ?? "", type: f.type ?? "FIELD_INDEX", category: f.indexCategory, firstEventAt: iso(f.firstEventTime), lastEventAt: iso(f.lastEventTime) })),
  };
}

export async function setFieldIndexes(t: Target, group: string, fields: string[]) {
  const client = await logs(t);
  if (!fields.length) await client.send(new DeleteIndexPolicyCommand({ logGroupIdentifier: group }));
  else await client.send(new PutIndexPolicyCommand({ logGroupIdentifier: group, policyDocument: JSON.stringify({ Fields: fields }) }));
}

export async function getTransformer(t: Target, group: string) {
  const r = await (await logs(t)).send(new GetTransformerCommand({ logGroupIdentifier: group })).catch((e) => {
    if (e?.name === "ResourceNotFoundException") return null;
    throw e;
  });
  return r?.transformerConfig?.length ? { config: r.transformerConfig as unknown as Record<string, unknown>[], updatedAt: iso(r.lastModifiedTime) } : null;
}

export async function putTransformer(t: Target, group: string, config: Record<string, unknown>[]) {
  await (await logs(t)).send(new PutTransformerCommand({ logGroupIdentifier: group, transformerConfig: config as never }));
}

export async function deleteTransformer(t: Target, group: string) {
  await (await logs(t)).send(new DeleteTransformerCommand({ logGroupIdentifier: group }));
}

// ---------- Anomaly detection ----------

export async function listAnomalyDetectors(t: Target, group: string): Promise<AnomalyDetector[]> {
  const arn = arnOf(t, group);
  const { anomalyDetectors = [] } = await (await logs(t)).send(new ListLogAnomalyDetectorsCommand({ filterLogGroupArn: arn }));
  return anomalyDetectors
    .filter((d) => d.logGroupArnList?.some((a) => a.replace(/:\*$/, "") === arn))
    .map((d) => ({
      arn: d.anomalyDetectorArn!,
      name: d.detectorName,
      frequency: d.evaluationFrequency,
      pattern: d.filterPattern,
      status: d.anomalyDetectorStatus,
      visibilityDays: d.anomalyVisibilityTime,
      createdAt: iso(d.creationTimeStamp),
    }));
}

export interface DetectorInput {
  name?: string;
  frequency: string;
  pattern?: string;
  visibilityDays: number;
}

export async function createAnomalyDetector(t: Target, group: string, input: DetectorInput) {
  await (await logs(t)).send(
    new CreateLogAnomalyDetectorCommand({
      logGroupArnList: [arnOf(t, group)],
      detectorName: input.name || undefined,
      evaluationFrequency: input.frequency as never,
      filterPattern: input.pattern || undefined,
      anomalyVisibilityTime: input.visibilityDays,
    }),
  );
}

export async function updateAnomalyDetector(t: Target, arn: string, input: DetectorInput & { enabled: boolean }) {
  await (await logs(t)).send(
    new UpdateLogAnomalyDetectorCommand({
      anomalyDetectorArn: arn,
      enabled: input.enabled,
      evaluationFrequency: input.frequency as never,
      filterPattern: input.pattern || undefined,
      anomalyVisibilityTime: input.visibilityDays,
    }),
  );
}

export async function deleteAnomalyDetector(t: Target, arn: string) {
  await (await logs(t)).send(new DeleteLogAnomalyDetectorCommand({ anomalyDetectorArn: arn }));
}

export async function listAnomalies(t: Target, detectorArn: string): Promise<Anomaly[]> {
  const { anomalies = [] } = await (await logs(t)).send(new ListAnomaliesCommand({ anomalyDetectorArn: detectorArn }));
  return anomalies.map((a) => ({
    id: a.anomalyId!,
    description: a.description,
    pattern: a.patternString,
    priority: a.priority,
    state: a.state,
    firstSeen: iso(a.firstSeen),
    lastSeen: iso(a.lastSeen),
    active: a.active,
  }));
}

// ---------- Contributor Insights (CloudWatch rules over log groups) ----------

/** Contributor Insights rules over log groups: all of them, or those that read `group`. */
export async function listInsightRules(t: Target, group?: string): Promise<InsightRule[]> {
  const cw = await getClient("cloudwatch", t.port, t.region);
  const rules = [];
  let NextToken: string | undefined;
  do {
    const page = await cw.send(new DescribeInsightRulesCommand({ NextToken }));
    rules.push(...(page.InsightRules ?? []));
    NextToken = page.NextToken;
  } while (NextToken);
  return rules
    .map((r) => {
      let groups: string[] = [];
      try {
        groups = JSON.parse(r.Definition ?? "{}").LogGroupNames ?? [];
      } catch {
        groups = [];
      }
      return { name: r.Name!, state: r.State ?? "ENABLED", definition: r.Definition ?? "", groups };
    })
    .filter((r) => !group || r.groups.includes(group));
}

export async function putInsightRule(t: Target, name: string, definition: string) {
  const cw = await getClient("cloudwatch", t.port, t.region);
  await cw.send(new PutInsightRuleCommand({ RuleName: name, RuleDefinition: definition, RuleState: "ENABLED" }));
}

export async function setInsightRuleState(t: Target, names: string[], action: "enable" | "disable" | "delete") {
  const cw = await getClient("cloudwatch", t.port, t.region);
  const input = { RuleNames: names };
  const r =
    action === "enable"
      ? await cw.send(new EnableInsightRulesCommand(input))
      : action === "disable"
        ? await cw.send(new DisableInsightRulesCommand(input))
        : await cw.send(new DeleteInsightRulesCommand(input));
  const failure = r.Failures?.[0];
  if (failure) throw new HttpError(400, failure.FailureCode ?? "Failed", failure.FailureDescription ?? "The rule couldn't be changed.");
}

/** The top contributors of a rule over the last `hours` hours. */
export async function insightRuleReport(t: Target, name: string, hours: number) {
  const cw = await getClient("cloudwatch", t.port, t.region);
  const end = new Date();
  const r = await cw.send(
    new GetInsightRuleReportCommand({
      RuleName: name,
      StartTime: new Date(end.getTime() - hours * 3_600_000),
      EndTime: end,
      Period: hours <= 3 ? 60 : hours <= 24 ? 300 : 3600,
      MaxContributorCount: 10,
    }),
  );
  return {
    keyLabels: r.KeyLabels ?? [],
    total: r.AggregateValue ?? 0,
    unique: r.ApproximateUniqueCount ?? 0,
    contributors: (r.Contributors ?? []).map((c) => ({ keys: c.Keys ?? [], value: c.ApproximateAggregateValue ?? 0 })),
  };
}

// ---------- Logs Insights ----------

/** Runs a Logs Insights query and waits (up to 30 s) for it to finish. */
export async function runInsightsQuery(t: Target, input: { groups: string[]; query: string; startTime: number; endTime: number }) {
  const client = await logs(t);
  const { queryId } = await client.send(
    new StartQueryCommand({ logGroupNames: input.groups, queryString: input.query, startTime: input.startTime, endTime: input.endTime, limit: 10000 }),
  );
  const deadline = Date.now() + 30_000;
  for (;;) {
    const r = await client.send(new GetQueryResultsCommand({ queryId }));
    if (r.status !== "Running" && r.status !== "Scheduled") {
      const rows = (r.results ?? []).map((row) => Object.fromEntries(row.filter((f) => f.field !== "@ptr").map((f) => [f.field!, f.value ?? ""])));
      return {
        queryId,
        status: r.status,
        rows,
        statistics: r.statistics ? { recordsMatched: r.statistics.recordsMatched, recordsScanned: r.statistics.recordsScanned, bytesScanned: r.statistics.bytesScanned } : undefined,
      };
    }
    if (Date.now() > deadline) throw new HttpError(504, "QueryTimeout", "The query took longer than 30 seconds.");
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

export async function listSavedQueries(t: Target): Promise<SavedQuery[]> {
  const { queryDefinitions = [] } = await (await logs(t)).send(new DescribeQueryDefinitionsCommand({ maxResults: 1000 }));
  return queryDefinitions.map((q) => ({ id: q.queryDefinitionId!, name: q.name ?? "", query: q.queryString ?? "", groups: q.logGroupNames ?? [], modifiedAt: iso(q.lastModified) }));
}

export async function saveQuery(t: Target, input: { id?: string; name: string; query: string; groups: string[] }) {
  const { queryDefinitionId } = await (await logs(t)).send(
    new PutQueryDefinitionCommand({ queryDefinitionId: input.id, name: input.name, queryString: input.query, logGroupNames: input.groups.length ? input.groups : undefined }),
  );
  return { id: queryDefinitionId };
}

export async function deleteSavedQuery(t: Target, id: string) {
  await (await logs(t)).send(new DeleteQueryDefinitionCommand({ queryDefinitionId: id }));
}

/** Recent queries, newest first. The stored query text starts with a SOURCE clause, which is dropped. */
export async function queryHistory(t: Target): Promise<QueryHistoryEntry[]> {
  const { queries = [] } = await (await logs(t)).send(new DescribeQueriesCommand({ maxResults: 100 }));
  return queries
    .map((q) => ({
      id: q.queryId!,
      query: (q.queryString ?? "").replace(/^SOURCE\s+[\s\S]*?\|\s*/, ""),
      status: q.status,
      createdAt: iso(q.createTime),
      group: q.logGroupName,
    }))
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

export async function logGroupFields(t: Target, group: string) {
  const { logGroupFields = [] } = await (await logs(t)).send(new GetLogGroupFieldsCommand({ logGroupName: group }));
  return logGroupFields.map((f) => ({ name: f.name ?? "", percent: f.percent ?? 0 }));
}
