import "server-only";
import {
  DeleteAlarmMuteRuleCommand,
  DeleteAlarmsCommand,
  DeleteAnomalyDetectorCommand,
  DeleteDashboardsCommand,
  DeleteMetricStreamCommand,
  DescribeAlarmHistoryCommand,
  DescribeAlarmsCommand,
  DescribeAnomalyDetectorsCommand,
  DisableAlarmActionsCommand,
  EnableAlarmActionsCommand,
  GetAlarmMuteRuleCommand,
  GetDashboardCommand,
  GetMetricDataCommand,
  GetMetricStreamCommand,
  GetMetricWidgetImageCommand,
  ListAlarmMuteRulesCommand,
  ListDashboardsCommand,
  ListMetricStreamsCommand,
  ListMetricsCommand,
  ListTagsForResourceCommand,
  PutAlarmMuteRuleCommand,
  PutAnomalyDetectorCommand,
  PutCompositeAlarmCommand,
  PutDashboardCommand,
  PutLogAlarmCommand,
  PutMetricAlarmCommand,
  PutMetricStreamCommand,
  StartMetricStreamsCommand,
  StopMetricStreamsCommand,
  TagResourceCommand,
  UntagResourceCommand,
  type CloudWatchClient,
  type CompositeAlarm,
  type MetricAlarm,
  type MetricDataQuery,
  type ComparisonOperator,
  type StandardUnit,
  type Statistic,
  type LogAlarm,
} from "@aws-sdk/client-cloudwatch";
import { DescribeDeliveryStreamCommand, ListDeliveryStreamsCommand } from "@aws-sdk/client-firehose";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { Target } from "@/server/services/s3";
import {
  actionLists,
  actionsOf,
  BAND_COMPARISONS,
  conditionText,
  isAnomalyBand,
  isExtendedStatistic,
  isInsightsQuery,
  muteDuration,
  muteSchedule,
  nextId,
  parseBand,
  ruleAlarms,
  type AlarmAction,
  type AlarmState,
  type AlarmType,
  type CompositeAlarmForm,
  type Dimension,
  type GraphRow,
  type LogAlarmForm,
  type MetricAlarmForm,
  type MetricId,
  type MetricStreamForm,
  type MuteRuleForm,
  type TagPair,
} from "@/lib/cloudwatch";

const cw = (t: Target): Promise<CloudWatchClient> => getClient("cloudwatch", t.port, t.region);
const dims = (d: Dimension[]) => d.map((x) => ({ Name: x.name, Value: x.value }));
const fromDims = (d?: { Name?: string; Value?: string }[]) => (d ?? []).map((x) => ({ name: x.Name ?? "", value: x.Value ?? "" }));
const tagList = (tags: TagPair[]) => (tags.length ? tags.map((x) => ({ Key: x.key, Value: x.value })) : undefined);

// ---------- Metrics ----------

/** Every metric in the Region (ListMetrics shows metrics with data in the last two weeks). */
export async function listMetrics(t: Target): Promise<MetricId[]> {
  const client = await cw(t);
  const out: MetricId[] = [];
  let NextToken: string | undefined;
  do {
    const page = await client.send(new ListMetricsCommand({ NextToken }));
    for (const m of page.Metrics ?? []) out.push({ namespace: m.Namespace ?? "", metricName: m.MetricName ?? "", dimensions: fromDims(m.Dimensions) });
    NextToken = page.NextToken;
  } while (NextToken && out.length < 20000);
  // ListMetrics can repeat a metric: keep one of each.
  const seen = new Set<string>();
  return out.filter((m) => {
    const k = JSON.stringify([m.namespace, m.metricName, [...m.dimensions].sort((a, b) => a.name.localeCompare(b.name))]);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export interface Series {
  rowId: string;
  label: string;
  points: { x: string; y: number }[];
  /** For ANOMALY_DETECTION_BAND: which edge of the band. */
  band?: "upper" | "lower";
  status?: string;
}

function queriesOf(rows: GraphRow[], defaultPeriod: number, returnAll = false): MetricDataQuery[] {
  return rows.map((r) =>
    r.kind === "metric"
      ? {
          Id: r.id,
          Label: r.label || undefined,
          ReturnData: returnAll || r.visible,
          MetricStat: { Metric: { Namespace: r.namespace, MetricName: r.metricName, Dimensions: dims(r.dimensions) }, Period: r.period || defaultPeriod, Stat: r.stat },
        }
      : {
          Id: r.id,
          Label: r.label || undefined,
          ReturnData: returnAll || r.visible,
          Expression: r.expression,
          Period: r.period ?? (isInsightsQuery(r.expression) || /SEARCH\s*\(/i.test(r.expression) ? defaultPeriod : undefined),
        },
  );
}

/** GetMetricData for the graph's rows. Results keep their row id; a band gives two series. */
export async function metricData(t: Target, rows: GraphRow[], start: Date, end: Date, period: number): Promise<{ series: Series[]; messages: string[] }> {
  if (!rows.length) return { series: [], messages: [] };
  const client = await cw(t);
  const series: Series[] = [];
  const messages: string[] = [];
  let NextToken: string | undefined;
  do {
    const r = await client.send(new GetMetricDataCommand({ MetricDataQueries: queriesOf(rows, period), StartTime: start, EndTime: end, ScanBy: "TimestampAscending", NextToken }));
    for (const res of r.MetricDataResults ?? []) {
      const points = (res.Timestamps ?? []).map((ts, i) => ({ x: ts.toISOString(), y: res.Values![i] })).sort((a, b) => a.x.localeCompare(b.x));
      const existing = series.find((s) => s.rowId === res.Id && s.label === (res.Label ?? res.Id));
      if (existing && NextToken) existing.points.push(...points);
      else series.push({ rowId: res.Id ?? "", label: res.Label ?? res.Id ?? "", points, status: res.StatusCode });
      for (const m of res.Messages ?? []) messages.push(`${res.Id}: ${m.Value ?? m.Code}`);
    }
    for (const m of r.Messages ?? []) messages.push(m.Value ?? m.Code ?? "");
    NextToken = r.NextToken;
  } while (NextToken);
  // A band expression returns its two edges under one id: the higher values are the upper edge.
  for (const row of rows) {
    if (row.kind !== "expression" || !isAnomalyBand(row.expression)) continue;
    const edges = series.filter((s) => s.rowId === row.id);
    if (edges.length === 2) {
      const avg = (s: Series) => s.points.reduce((a, p) => a + p.y, 0) / Math.max(s.points.length, 1);
      const [hi, lo] = avg(edges[0]) >= avg(edges[1]) ? edges : [edges[1], edges[0]];
      hi.band = "upper";
      lo.band = "lower";
    }
  }
  return { series, messages };
}

/** GetMetricWidgetImage: the graph as a PNG, base64-encoded. */
export async function widgetImage(t: Target, widget: Record<string, unknown>): Promise<string> {
  const r = await (await cw(t)).send(new GetMetricWidgetImageCommand({ MetricWidget: JSON.stringify(widget), OutputFormat: "png" }));
  return Buffer.from(r.MetricWidgetImage ?? new Uint8Array()).toString("base64");
}

// ---------- Anomaly detection models ----------

export interface AnomalyModel {
  namespace: string;
  metricName: string;
  dimensions: Dimension[];
  stat: string;
  state: string;
  excluded: { start: string; end: string }[];
  timezone?: string;
}

export async function listAnomalyModels(t: Target): Promise<AnomalyModel[]> {
  const client = await cw(t);
  const out: AnomalyModel[] = [];
  let NextToken: string | undefined;
  do {
    const r = await client.send(new DescribeAnomalyDetectorsCommand({ NextToken }));
    for (const d of r.AnomalyDetectors ?? []) {
      const s = d.SingleMetricAnomalyDetector;
      if (!s) continue;
      out.push({
        namespace: s.Namespace ?? "",
        metricName: s.MetricName ?? "",
        dimensions: fromDims(s.Dimensions),
        stat: s.Stat ?? "",
        state: d.StateValue ?? "",
        excluded: (d.Configuration?.ExcludedTimeRanges ?? []).map((x) => ({ start: x.StartTime!.toISOString(), end: x.EndTime!.toISOString() })),
        timezone: d.Configuration?.MetricTimezone,
      });
    }
    NextToken = r.NextToken;
  } while (NextToken);
  return out;
}

export async function putAnomalyModel(t: Target, m: Omit<AnomalyModel, "state">) {
  await (await cw(t)).send(
    new PutAnomalyDetectorCommand({
      SingleMetricAnomalyDetector: { Namespace: m.namespace, MetricName: m.metricName, Dimensions: dims(m.dimensions), Stat: m.stat },
      Configuration: { ExcludedTimeRanges: m.excluded.map((x) => ({ StartTime: new Date(x.start), EndTime: new Date(x.end) })), MetricTimezone: m.timezone || undefined },
    }),
  );
}

export async function deleteAnomalyModel(t: Target, m: Pick<AnomalyModel, "namespace" | "metricName" | "dimensions" | "stat">) {
  await (await cw(t)).send(new DeleteAnomalyDetectorCommand({ SingleMetricAnomalyDetector: { Namespace: m.namespace, MetricName: m.metricName, Dimensions: dims(m.dimensions), Stat: m.stat } }));
}

// ---------- Alarms ----------

export interface AlarmSummary {
  name: string;
  arn: string;
  type: AlarmType;
  state: AlarmState;
  stateReason: string;
  stateUpdated?: string;
  actionsEnabled: boolean;
  hasActions: boolean;
  conditions: string;
  description: string;
  /** For metric alarms: the namespace and metric, to find alarms of a metric. */
  metric?: MetricId;
}

export interface MetricAlarmSpec {
  rows: GraphRow[];
  returnId: string;
  thresholdType: "static" | "anomaly";
  comparison: string;
  threshold?: number;
  bandWidth: number;
  evaluationPeriods: number;
  datapointsToAlarm: number;
  missing: string;
  lowSample: "evaluate" | "ignore";
  period: number;
}

export interface AlarmDetails extends AlarmSummary {
  stateReasonData?: string;
  configUpdated?: string;
  actions: AlarmAction[];
  metricAlarm?: MetricAlarmSpec;
  composite?: { rule: string; suppressor?: string; waitPeriod?: number; extensionPeriod?: number; suppressed?: boolean; suppressedReason?: string };
  log?: { logGroups: string[]; query: string; aggregation: string; rateMinutes: number; lookbackMinutes: number; endOffsetMinutes: number; roleArn: string; comparison: string; threshold: number; evaluate: number; toAlarm: number; missing: string; queryArn?: string };
  tags: TagPair[];
}

const iso = (d?: Date) => d?.toISOString();

/** A metric alarm's metric(s) as graph rows, and the row the alarm watches. */
function metricSpec(a: MetricAlarm): MetricAlarmSpec {
  const base = {
    comparison: a.ComparisonOperator ?? "GreaterThanThreshold",
    threshold: a.Threshold,
    evaluationPeriods: a.EvaluationPeriods ?? 1,
    datapointsToAlarm: a.DatapointsToAlarm ?? a.EvaluationPeriods ?? 1,
    missing: a.TreatMissingData ?? "missing",
    lowSample: (a.EvaluateLowSampleCountPercentile === "ignore" ? "ignore" : "evaluate") as "evaluate" | "ignore",
  };
  if (a.MetricName) {
    const stat = a.ExtendedStatistic ?? a.Statistic ?? "Average";
    const row: GraphRow = { kind: "metric", id: "m1", namespace: a.Namespace ?? "", metricName: a.MetricName, dimensions: fromDims(a.Dimensions), stat, period: a.Period ?? 300, label: "", visible: true, yAxis: "left" };
    return { ...base, rows: [row], returnId: "m1", thresholdType: "static", bandWidth: 2, period: a.Period ?? 300 };
  }
  const metrics = a.Metrics ?? [];
  const rows: GraphRow[] = metrics.map((m) =>
    m.MetricStat
      ? {
          kind: "metric",
          id: m.Id!,
          namespace: m.MetricStat.Metric?.Namespace ?? "",
          metricName: m.MetricStat.Metric?.MetricName ?? "",
          dimensions: fromDims(m.MetricStat.Metric?.Dimensions),
          stat: m.MetricStat.Stat ?? "Average",
          period: m.MetricStat.Period ?? 300,
          label: m.Label ?? "",
          visible: Boolean(m.ReturnData),
          yAxis: "left",
        }
      : { kind: "expression", id: m.Id!, expression: m.Expression ?? "", period: m.Period, label: m.Label ?? "", visible: Boolean(m.ReturnData), yAxis: "left" },
  );
  const bandId = a.ThresholdMetricId;
  const band = rows.find((r) => r.id === bandId);
  const bandInfo = band?.kind === "expression" ? parseBand(band.expression) : null;
  const returnId = bandInfo?.metricId ?? metrics.find((m) => m.ReturnData && m.Id !== bandId)?.Id ?? rows[0]?.id ?? "";
  const watched = rows.find((r) => r.id === returnId);
  const period = watched?.kind === "metric" ? watched.period : (watched?.period ?? rows.find((r) => r.kind === "metric")?.period ?? 300);
  return {
    ...base,
    rows: bandInfo ? rows.filter((r) => r.id !== bandId) : rows,
    returnId,
    thresholdType: bandInfo ? "anomaly" : "static",
    bandWidth: bandInfo?.width ?? 2,
    period: typeof period === "number" ? period : 300,
  };
}

function subjectOf(spec: MetricAlarmSpec): string {
  const r = spec.rows.find((x) => x.id === spec.returnId);
  if (!r) return spec.returnId;
  return r.kind === "metric" ? r.metricName : r.label || r.id;
}

function metricSummary(a: MetricAlarm): AlarmSummary {
  const spec = metricSpec(a);
  const watched = spec.rows.find((r) => r.id === spec.returnId);
  return {
    name: a.AlarmName!,
    arn: a.AlarmArn ?? "",
    type: "MetricAlarm",
    state: (a.StateValue ?? "INSUFFICIENT_DATA") as AlarmState,
    stateReason: a.StateReason ?? "",
    stateUpdated: iso(a.StateUpdatedTimestamp),
    actionsEnabled: a.ActionsEnabled !== false,
    hasActions: Boolean(a.AlarmActions?.length || a.OKActions?.length || a.InsufficientDataActions?.length),
    conditions: conditionText({ subject: subjectOf(spec), comparison: spec.comparison, threshold: spec.threshold, evaluationPeriods: spec.evaluationPeriods, datapointsToAlarm: spec.datapointsToAlarm, periodSeconds: spec.period }),
    description: a.AlarmDescription ?? "",
    metric: watched?.kind === "metric" ? { namespace: watched.namespace, metricName: watched.metricName, dimensions: watched.dimensions } : undefined,
  };
}

function compositeSummary(a: CompositeAlarm): AlarmSummary {
  return {
    name: a.AlarmName!,
    arn: a.AlarmArn ?? "",
    type: "CompositeAlarm",
    state: (a.StateValue ?? "INSUFFICIENT_DATA") as AlarmState,
    stateReason: a.StateReason ?? "",
    stateUpdated: iso(a.StateUpdatedTimestamp),
    actionsEnabled: a.ActionsEnabled !== false,
    hasActions: Boolean(a.AlarmActions?.length || a.OKActions?.length || a.InsufficientDataActions?.length),
    conditions: a.AlarmRule ?? "",
    description: a.AlarmDescription ?? "",
  };
}

function logSummary(a: LogAlarm): AlarmSummary {
  const cmp = a.ComparisonOperator ?? "";
  const symbol = ({ GreaterThanThreshold: ">", GreaterThanOrEqualToThreshold: ">=", LessThanThreshold: "<", LessThanOrEqualToThreshold: "<=" } as Record<string, string>)[cmp] ?? cmp;
  return {
    name: a.AlarmName!,
    arn: a.AlarmArn ?? "",
    type: "LogAlarm",
    state: (a.StateValue ?? "INSUFFICIENT_DATA") as AlarmState,
    stateReason: a.StateReason ?? "",
    stateUpdated: iso(a.StateUpdatedTimestamp),
    actionsEnabled: a.ActionsEnabled !== false,
    hasActions: Boolean(a.AlarmActions?.length || a.OKActions?.length || a.InsufficientDataActions?.length),
    conditions: `${a.ScheduledQueryConfiguration?.AggregationExpression ?? "result"} ${symbol} ${a.Threshold} for ${a.QueryResultsToAlarm} out of ${a.QueryResultsToEvaluate} query results`,
    description: a.AlarmDescription ?? "",
  };
}

async function describeAll(client: CloudWatchClient, input: { AlarmNames?: string[] } = {}) {
  const metric: MetricAlarm[] = [];
  const composite: CompositeAlarm[] = [];
  const log: LogAlarm[] = [];
  let NextToken: string | undefined;
  do {
    const r = await client.send(new DescribeAlarmsCommand({ ...input, AlarmTypes: ["MetricAlarm", "CompositeAlarm", "LogAlarm"], NextToken }));
    metric.push(...(r.MetricAlarms ?? []));
    composite.push(...(r.CompositeAlarms ?? []));
    log.push(...(r.LogAlarms ?? []));
    NextToken = r.NextToken;
  } while (NextToken);
  return { metric, composite, log };
}

export async function listAlarms(t: Target): Promise<AlarmSummary[]> {
  const { metric, composite, log } = await describeAll(await cw(t));
  return [...metric.map(metricSummary), ...composite.map(compositeSummary), ...log.map(logSummary)].sort((a, b) => a.name.localeCompare(b.name));
}

async function tagsOf(client: CloudWatchClient, arn: string): Promise<TagPair[]> {
  try {
    const r = await client.send(new ListTagsForResourceCommand({ ResourceARN: arn }));
    return (r.Tags ?? []).map((x) => ({ key: x.Key!, value: x.Value ?? "" }));
  } catch {
    return [];
  }
}

const lists = (a: { AlarmActions?: string[]; OKActions?: string[]; InsufficientDataActions?: string[] }) => ({ ALARM: a.AlarmActions ?? [], OK: a.OKActions ?? [], INSUFFICIENT_DATA: a.InsufficientDataActions ?? [] });

export async function getAlarm(t: Target, name: string): Promise<AlarmDetails> {
  const client = await cw(t);
  const { metric, composite, log } = await describeAll(client, { AlarmNames: [name] });
  if (metric[0]) {
    const a = metric[0];
    return { ...metricSummary(a), stateReasonData: a.StateReasonData, configUpdated: iso(a.AlarmConfigurationUpdatedTimestamp), actions: actionsOf(lists(a)), metricAlarm: metricSpec(a), tags: await tagsOf(client, a.AlarmArn!) };
  }
  if (composite[0]) {
    const a = composite[0];
    return {
      ...compositeSummary(a),
      stateReasonData: a.StateReasonData,
      configUpdated: iso(a.AlarmConfigurationUpdatedTimestamp),
      actions: actionsOf(lists(a)),
      composite: {
        rule: a.AlarmRule ?? "",
        suppressor: a.ActionsSuppressor,
        waitPeriod: a.ActionsSuppressorWaitPeriod,
        extensionPeriod: a.ActionsSuppressorExtensionPeriod,
        suppressed: a.ActionsSuppressedBy ? String(a.ActionsSuppressedBy) !== "None" : undefined,
        suppressedReason: a.ActionsSuppressedReason,
      },
      tags: await tagsOf(client, a.AlarmArn!),
    };
  }
  if (log[0]) {
    const a = log[0];
    const q = a.ScheduledQueryConfiguration;
    const rate = /rate\((\d+)\s+(minute|minutes|hour|hours|day|days)\)/.exec(q?.ScheduleConfiguration?.ScheduleExpression ?? "");
    const rateMinutes = rate ? Number(rate[1]) * (rate[2].startsWith("hour") ? 60 : rate[2].startsWith("day") ? 1440 : 1) : 5;
    return {
      ...logSummary(a),
      configUpdated: iso(a.AlarmConfigurationUpdatedTimestamp),
      actions: actionsOf(lists(a)),
      log: {
        logGroups: q?.LogGroupIdentifiers ?? [],
        query: q?.QueryString ?? "",
        aggregation: q?.AggregationExpression ?? "",
        rateMinutes,
        lookbackMinutes: Math.round((q?.ScheduleConfiguration?.StartTimeOffset ?? 300) / 60),
        endOffsetMinutes: Math.round((q?.ScheduleConfiguration?.EndTimeOffset ?? 0) / 60),
        roleArn: q?.ScheduledQueryRoleARN ?? "",
        comparison: a.ComparisonOperator ?? "",
        threshold: a.Threshold ?? 0,
        evaluate: a.QueryResultsToEvaluate ?? 1,
        toAlarm: a.QueryResultsToAlarm ?? 1,
        missing: a.TreatMissingData ?? "missing",
        queryArn: q?.QueryARN,
      },
      tags: await tagsOf(client, a.AlarmArn!),
    };
  }
  throw new HttpError(404, "ResourceNotFound", `There's no alarm named ${name}.`);
}

export async function alarmHistory(t: Target, name: string, type?: string) {
  const client = await cw(t);
  const items: { time: string; type: string; summary: string; data?: string }[] = [];
  let NextToken: string | undefined;
  do {
    const r = await client.send(
      new DescribeAlarmHistoryCommand({
        AlarmName: name,
        AlarmTypes: ["MetricAlarm", "CompositeAlarm", "LogAlarm"],
        HistoryItemType: type ? (type as "StateUpdate") : undefined,
        ScanBy: "TimestampDescending",
        NextToken,
      }),
    );
    for (const h of r.AlarmHistoryItems ?? []) items.push({ time: iso(h.Timestamp) ?? "", type: h.HistoryItemType ?? "", summary: h.HistorySummary ?? "", data: h.HistoryData });
    NextToken = r.NextToken;
  } while (NextToken && items.length < 500);
  return items;
}

/** Composite alarms whose rule names this alarm. */
export async function parentAlarms(t: Target, name: string): Promise<AlarmSummary[]> {
  const { composite } = await describeAll(await cw(t));
  return composite.filter((c) => ruleAlarms(c.AlarmRule ?? "").includes(name)).map(compositeSummary);
}

function metricAlarmInput(f: MetricAlarmForm, region: string) {
  const l = actionLists(f.actions, region);
  const common = {
    AlarmName: f.name,
    AlarmDescription: f.description || undefined,
    ActionsEnabled: f.actionsEnabled,
    AlarmActions: l.ALARM,
    OKActions: l.OK,
    InsufficientDataActions: l.INSUFFICIENT_DATA,
    EvaluationPeriods: f.evaluationPeriods,
    DatapointsToAlarm: f.datapointsToAlarm,
    TreatMissingData: f.missing,
    Tags: tagList(f.tags),
  };
  const rows = f.rows.filter((r) => !(r.kind === "expression" && isAnomalyBand(r.expression)));
  const watched = rows.find((r) => r.id === f.returnId)!;
  if (f.thresholdType === "static" && rows.length === 1 && watched.kind === "metric") {
    const ext = isExtendedStatistic(watched.stat);
    return {
      ...common,
      Namespace: watched.namespace,
      MetricName: watched.metricName,
      Dimensions: dims(watched.dimensions),
      Period: watched.period,
      Statistic: ext ? undefined : (watched.stat as Statistic),
      ExtendedStatistic: ext ? watched.stat : undefined,
      EvaluateLowSampleCountPercentile: ext ? f.lowSample : undefined,
      Threshold: f.threshold,
      ComparisonOperator: f.comparison as ComparisonOperator,
    };
  }
  const metrics: MetricDataQuery[] = rows.map((r) =>
    r.kind === "metric"
      ? { Id: r.id, Label: r.label || undefined, ReturnData: r.id === f.returnId, MetricStat: { Metric: { Namespace: r.namespace, MetricName: r.metricName, Dimensions: dims(r.dimensions) }, Period: r.period, Stat: r.stat } }
      : { Id: r.id, Label: r.label || undefined, ReturnData: r.id === f.returnId, Expression: r.expression, Period: r.period ?? (isInsightsQuery(r.expression) ? 60 : undefined) },
  );
  if (f.thresholdType === "anomaly") {
    const bandId = nextId(rows, "ad");
    metrics.push({ Id: bandId, Label: `${f.returnId} (expected)`, ReturnData: true, Expression: `ANOMALY_DETECTION_BAND(${f.returnId}, ${f.bandWidth})` });
    return { ...common, Metrics: metrics, ThresholdMetricId: bandId, ComparisonOperator: (BAND_COMPARISONS.some((b) => b.value === f.comparison) ? f.comparison : "LessThanLowerOrGreaterThanUpperThreshold") as ComparisonOperator };
  }
  return { ...common, Metrics: metrics, Threshold: f.threshold, ComparisonOperator: f.comparison as ComparisonOperator };
}

export async function putMetricAlarm(t: Target, f: MetricAlarmForm) {
  await (await cw(t)).send(new PutMetricAlarmCommand(metricAlarmInput(f, t.region)));
}

export async function putCompositeAlarm(t: Target, f: CompositeAlarmForm) {
  const l = actionLists(f.actions, t.region);
  await (await cw(t)).send(
    new PutCompositeAlarmCommand({
      AlarmName: f.name,
      AlarmDescription: f.description || undefined,
      AlarmRule: f.rule.trim(),
      ActionsEnabled: f.actionsEnabled,
      AlarmActions: l.ALARM,
      OKActions: l.OK,
      InsufficientDataActions: l.INSUFFICIENT_DATA,
      ActionsSuppressor: f.suppressor || undefined,
      ActionsSuppressorWaitPeriod: f.suppressor ? f.waitPeriod : undefined,
      ActionsSuppressorExtensionPeriod: f.suppressor ? f.extensionPeriod : undefined,
      Tags: tagList(f.tags),
    }),
  );
}

export async function putLogAlarm(t: Target, f: LogAlarmForm) {
  const l = actionLists(f.actions, t.region);
  await (await cw(t)).send(
    new PutLogAlarmCommand({
      AlarmName: f.name,
      AlarmDescription: f.description || undefined,
      ScheduledQueryConfiguration: {
        QueryString: f.query,
        LogGroupIdentifiers: f.logGroups,
        ScheduledQueryRoleARN: f.roleArn,
        AggregationExpression: f.aggregation,
        ScheduleConfiguration: { ScheduleExpression: `rate(${f.rateMinutes} minute${f.rateMinutes === 1 ? "" : "s"})`, StartTimeOffset: f.lookbackMinutes * 60 },
      },
      QueryResultsToEvaluate: f.evaluate,
      QueryResultsToAlarm: f.toAlarm,
      Threshold: f.threshold,
      ComparisonOperator: f.comparison as ComparisonOperator,
      TreatMissingData: f.missing,
      ActionsEnabled: f.actionsEnabled,
      AlarmActions: l.ALARM,
      OKActions: l.OK,
      InsufficientDataActions: l.INSUFFICIENT_DATA,
      Tags: tagList(f.tags),
    }),
  );
}

export async function deleteAlarms(t: Target, names: string[]) {
  await (await cw(t)).send(new DeleteAlarmsCommand({ AlarmNames: names }));
}

export async function setAlarmActions(t: Target, names: string[], enabled: boolean) {
  const client = await cw(t);
  if (enabled) await client.send(new EnableAlarmActionsCommand({ AlarmNames: names }));
  else await client.send(new DisableAlarmActionsCommand({ AlarmNames: names }));
}

/** Manage tags: replaces the alarm's (or another CloudWatch resource's) tags. */
export async function setResourceTags(t: Target, arn: string, tags: TagPair[]) {
  const client = await cw(t);
  const current = await tagsOf(client, arn);
  const removed = current.filter((c) => !tags.some((x) => x.key === c.key)).map((c) => c.key);
  if (removed.length) await client.send(new UntagResourceCommand({ ResourceARN: arn, TagKeys: removed }));
  if (tags.length) await client.send(new TagResourceCommand({ ResourceARN: arn, Tags: tags.map((x) => ({ Key: x.key, Value: x.value })) }));
}

// ---------- Alarm mute rules ----------

export interface MuteRule {
  name: string;
  arn: string;
  description: string;
  status: string;
  type: string;
  expression: string;
  duration: string;
  timezone: string;
  startDate?: string;
  expireDate?: string;
  alarms: string[];
  updated?: string;
}

async function getMute(client: CloudWatchClient, name: string): Promise<MuteRule> {
  const r = await client.send(new GetAlarmMuteRuleCommand({ AlarmMuteRuleName: name }));
  return {
    name: r.Name ?? name,
    arn: r.AlarmMuteRuleArn ?? "",
    description: r.Description ?? "",
    status: r.Status ?? "",
    type: r.MuteType ?? "",
    expression: r.Rule?.Schedule?.Expression ?? "",
    duration: r.Rule?.Schedule?.Duration ?? "",
    timezone: r.Rule?.Schedule?.Timezone ?? "UTC",
    startDate: iso(r.StartDate),
    expireDate: iso(r.ExpireDate),
    alarms: r.MuteTargets?.AlarmNames ?? [],
    updated: iso(r.LastUpdatedTimestamp),
  };
}

export async function listMuteRules(t: Target): Promise<MuteRule[]> {
  const client = await cw(t);
  const names: string[] = [];
  let NextToken: string | undefined;
  do {
    const r = await client.send(new ListAlarmMuteRulesCommand({ NextToken }));
    for (const s of r.AlarmMuteRuleSummaries ?? []) {
      const name = (s as { Name?: string }).Name ?? s.AlarmMuteRuleArn?.split(":alarm-mute-rule:")[1];
      if (name) names.push(name);
    }
    NextToken = r.NextToken;
  } while (NextToken);
  return (await Promise.all(names.map((n) => getMute(client, n)))).sort((a, b) => a.name.localeCompare(b.name));
}

export const getMuteRule = async (t: Target, name: string) => getMute(await cw(t), name);

export async function putMuteRule(t: Target, f: MuteRuleForm) {
  await (await cw(t)).send(
    new PutAlarmMuteRuleCommand({
      Name: f.name,
      Description: f.description || undefined,
      Rule: { Schedule: { Expression: muteSchedule(f), Duration: muteDuration(f.durationValue, f.durationUnit), Timezone: f.timezone || "UTC" } },
      MuteTargets: { AlarmNames: f.alarms },
      StartDate: f.startDate ? new Date(f.startDate) : undefined,
      ExpireDate: f.expireDate ? new Date(f.expireDate) : undefined,
      Tags: tagList(f.tags),
    }),
  );
}

export async function deleteMuteRules(t: Target, names: string[]) {
  const client = await cw(t);
  for (const n of names) await client.send(new DeleteAlarmMuteRuleCommand({ AlarmMuteRuleName: n }));
}

// ---------- Dashboards ----------

export async function listDashboards(t: Target) {
  const client = await cw(t);
  const out: { name: string; arn: string; updated?: string; size: number }[] = [];
  let NextToken: string | undefined;
  do {
    const r = await client.send(new ListDashboardsCommand({ NextToken }));
    for (const d of r.DashboardEntries ?? []) out.push({ name: d.DashboardName!, arn: d.DashboardArn ?? "", updated: iso(d.LastModified), size: d.Size ?? 0 });
    NextToken = r.NextToken;
  } while (NextToken);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getDashboard(t: Target, name: string) {
  const r = await (await cw(t)).send(new GetDashboardCommand({ DashboardName: name }));
  return { name: r.DashboardName ?? name, arn: r.DashboardArn ?? "", body: r.DashboardBody ?? '{"widgets":[]}' };
}

export async function putDashboard(t: Target, name: string, body: string) {
  const r = await (await cw(t)).send(new PutDashboardCommand({ DashboardName: name, DashboardBody: body }));
  return (r.DashboardValidationMessages ?? []).map((m) => `${m.DataPath ?? ""} ${m.Message ?? ""}`.trim());
}

export async function deleteDashboards(t: Target, names: string[]) {
  await (await cw(t)).send(new DeleteDashboardsCommand({ DashboardNames: names }));
}

// ---------- Metric streams ----------

export interface MetricStream {
  name: string;
  arn: string;
  state: string;
  firehoseArn: string;
  roleArn?: string;
  outputFormat: string;
  created?: string;
  updated?: string;
  include: { namespace: string; metrics: string[] }[];
  exclude: { namespace: string; metrics: string[] }[];
  statistics: { namespace: string; metricName: string; stats: string[] }[];
  includeLinkedAccounts: boolean;
}

export async function listMetricStreams(t: Target): Promise<MetricStream[]> {
  const client = await cw(t);
  const out: MetricStream[] = [];
  let NextToken: string | undefined;
  do {
    const r = await client.send(new ListMetricStreamsCommand({ NextToken }));
    for (const s of r.Entries ?? [])
      out.push({ name: s.Name!, arn: s.Arn ?? "", state: s.State ?? "", firehoseArn: s.FirehoseArn ?? "", outputFormat: s.OutputFormat ?? "", created: iso(s.CreationDate), updated: iso(s.LastUpdateDate), include: [], exclude: [], statistics: [], includeLinkedAccounts: false });
    NextToken = r.NextToken;
  } while (NextToken);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getMetricStream(t: Target, name: string): Promise<MetricStream & { tags: TagPair[] }> {
  const client = await cw(t);
  const s = await client.send(new GetMetricStreamCommand({ Name: name }));
  const filters = (f?: { Namespace?: string; MetricNames?: string[] }[]) => (f ?? []).map((x) => ({ namespace: x.Namespace ?? "", metrics: x.MetricNames ?? [] }));
  return {
    name: s.Name ?? name,
    arn: s.Arn ?? "",
    state: s.State ?? "",
    firehoseArn: s.FirehoseArn ?? "",
    roleArn: s.RoleArn,
    outputFormat: s.OutputFormat ?? "",
    created: iso(s.CreationDate),
    updated: iso(s.LastUpdateDate),
    include: filters(s.IncludeFilters),
    exclude: filters(s.ExcludeFilters),
    statistics: (s.StatisticsConfigurations ?? []).flatMap((c) => (c.IncludeMetrics ?? []).map((m) => ({ namespace: m.Namespace ?? "", metricName: m.MetricName ?? "", stats: c.AdditionalStatistics ?? [] }))),
    includeLinkedAccounts: Boolean(s.IncludeLinkedAccountsMetrics),
    tags: s.Arn ? await tagsOf(client, s.Arn) : [],
  };
}

export async function putMetricStream(t: Target, f: MetricStreamForm) {
  const filters = f.filters.map((x) => ({ Namespace: x.namespace, MetricNames: x.metrics.length ? x.metrics : undefined }));
  await (await cw(t)).send(
    new PutMetricStreamCommand({
      Name: f.name,
      FirehoseArn: f.firehoseArn,
      RoleArn: f.roleArn,
      OutputFormat: f.outputFormat as "json",
      IncludeFilters: f.scope === "include" ? filters : undefined,
      ExcludeFilters: f.scope === "exclude" ? filters : undefined,
      StatisticsConfigurations: f.statistics.length
        ? f.statistics.map((s) => ({ IncludeMetrics: [{ Namespace: s.namespace, MetricName: s.metricName }], AdditionalStatistics: s.stats }))
        : undefined,
      IncludeLinkedAccountsMetrics: f.includeLinkedAccounts || undefined,
      Tags: tagList(f.tags),
    }),
  );
}

export async function setStreamsState(t: Target, names: string[], action: "start" | "stop" | "delete") {
  const client = await cw(t);
  if (action === "start") await client.send(new StartMetricStreamsCommand({ Names: names }));
  else if (action === "stop") await client.send(new StopMetricStreamsCommand({ Names: names }));
  else for (const n of names) await client.send(new DeleteMetricStreamCommand({ Name: n }));
}

export async function listFirehoseStreams(t: Target): Promise<{ name: string; arn: string }[]> {
  const client = await getClient("firehose", t.port, t.region);
  const names: string[] = [];
  let ExclusiveStartDeliveryStreamName: string | undefined;
  for (;;) {
    const r = await client.send(new ListDeliveryStreamsCommand({ ExclusiveStartDeliveryStreamName, Limit: 100 }));
    names.push(...(r.DeliveryStreamNames ?? []));
    if (!r.HasMoreDeliveryStreams || !r.DeliveryStreamNames?.length) break;
    ExclusiveStartDeliveryStreamName = r.DeliveryStreamNames.at(-1);
  }
  return Promise.all(
    names.map(async (name) => {
      const d = await client.send(new DescribeDeliveryStreamCommand({ DeliveryStreamName: name }));
      return { name, arn: d.DeliveryStreamDescription?.DeliveryStreamARN ?? "" };
    }),
  );
}

// ---------- Overview ----------

export async function overview(t: Target) {
  const alarms = await listAlarms(t);
  const count = (s: AlarmState) => alarms.filter((a) => a.state === s).length;
  const recent = [...alarms].sort((a, b) => (b.stateUpdated ?? "").localeCompare(a.stateUpdated ?? "")).slice(0, 10);
  const [dashboards, streams] = await Promise.all([listDashboards(t).catch(() => []), listMetricStreams(t).catch(() => [])]);
  return { alarm: count("ALARM"), ok: count("OK"), insufficient: count("INSUFFICIENT_DATA"), total: alarms.length, recent, dashboards: dashboards.slice(0, 10), streams: streams.length };
}

export type { StandardUnit };
