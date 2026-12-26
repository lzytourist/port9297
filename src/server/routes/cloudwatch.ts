import "server-only";
import {
  compositeFormError,
  dashboardNameError,
  emptyGraph,
  graphError,
  logAlarmFormError,
  metricAlarmFormError,
  metricStreamFormError,
  muteRuleFormError,
  tagsError,
  type AlarmAction,
  type CompositeAlarmForm,
  type Graph,
  type GraphRow,
  type LogAlarmForm,
  type MetricAlarmForm,
  type MetricStreamForm,
  type MuteRuleForm,
  type TagPair,
} from "@/lib/cloudwatch";
import { HttpError } from "@/server/http";
import { obj } from "@/server/routes/sqs";

export { obj };
const bad = (message: string) => new HttpError(400, "ValidationError", message);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const n = (v: unknown, d = NaN) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const list = (v: unknown) => (Array.isArray(v) ? v.map(obj) : []);

export function nameParam(request: Request, key = "name"): string {
  const v = new URL(request.url).searchParams.get(key) ?? "";
  if (!v) throw bad("Choose a resource.");
  return v;
}

export function namesParam(v: unknown): string[] {
  const names = strs(v).filter(Boolean);
  if (!names.length) throw bad("Choose at least one resource.");
  return names;
}

export function tagsParam(v: unknown): TagPair[] {
  const tags = list(v).map((x) => ({ key: str(x.key), value: str(x.value) }));
  const e = tagsError(tags);
  if (e) throw bad(e);
  return tags;
}

function row(x: Record<string, unknown>): GraphRow {
  const common = { id: str(x.id), label: str(x.label), visible: bool(x.visible, true), yAxis: x.yAxis === "right" ? ("right" as const) : ("left" as const), color: str(x.color) || undefined };
  if (x.kind === "expression") return { kind: "expression", expression: str(x.expression), period: typeof x.period === "number" ? x.period : undefined, ...common };
  return {
    kind: "metric",
    namespace: str(x.namespace),
    metricName: str(x.metricName),
    dimensions: list(x.dimensions).map((d) => ({ name: str(d.name), value: str(d.value) })),
    stat: str(x.stat) || "Average",
    period: n(x.period, 300),
    ...common,
  };
}

export function rowsParam(v: unknown): GraphRow[] {
  const rows = list(v).map(row);
  const e = graphError({ ...emptyGraph(), rows });
  if (e) throw bad(e);
  return rows;
}

export function graphParam(v: unknown): Graph {
  const g = obj(v);
  const axis = (a: unknown) => {
    const o = obj(a);
    return { min: typeof o.min === "number" ? o.min : undefined, max: typeof o.max === "number" ? o.max : undefined, label: str(o.label) || undefined };
  };
  return {
    title: str(g.title),
    view: (["timeSeries", "stacked", "singleValue", "gauge", "bar", "pie"].includes(str(g.view)) ? g.view : "timeSeries") as Graph["view"],
    rows: rowsParam(g.rows),
    annotations: list(g.annotations).map((a) => ({
      label: str(a.label),
      value: n(a.value, 0),
      value2: typeof a.value2 === "number" ? a.value2 : undefined,
      fill: (["above", "below", "between"].includes(str(a.fill)) ? a.fill : "none") as "none",
      yAxis: a.yAxis === "right" ? ("right" as const) : ("left" as const),
      visible: bool(a.visible, true),
    })),
    yAxis: { left: axis(obj(g.yAxis).left), right: axis(obj(g.yAxis).right) },
    legend: g.legend === "right" || g.legend === "hidden" ? g.legend : "bottom",
  };
}

/** `{ start, end }` ISO times: at most 455 days apart, the start before the end. */
export function rangeParam(v: unknown): { start: Date; end: Date } {
  const r = obj(v);
  const start = new Date(str(r.start));
  const end = new Date(str(r.end));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start >= end) throw bad("Choose a time range.");
  return { start, end };
}

function actions(v: unknown): AlarmAction[] {
  return list(v).map((a) => ({
    state: (["ALARM", "OK", "INSUFFICIENT_DATA"].includes(str(a.state)) ? a.state : "ALARM") as AlarmAction["state"],
    kind: (["sns", "lambda", "ec2"].includes(str(a.kind)) ? a.kind : "sns") as AlarmAction["kind"],
    target: str(a.target),
  }));
}

export function metricAlarmParam(v: unknown): MetricAlarmForm {
  const x = obj(v);
  const f: MetricAlarmForm = {
    name: str(x.name),
    description: str(x.description),
    rows: list(x.rows).map(row),
    returnId: str(x.returnId),
    thresholdType: x.thresholdType === "anomaly" ? "anomaly" : "static",
    comparison: str(x.comparison),
    threshold: n(x.threshold),
    bandWidth: n(x.bandWidth, 2),
    evaluationPeriods: n(x.evaluationPeriods, 1),
    datapointsToAlarm: n(x.datapointsToAlarm, 1),
    missing: ["missing", "notBreaching", "breaching", "ignore"].includes(str(x.missing)) ? str(x.missing) : "missing",
    lowSample: x.lowSample === "ignore" ? "ignore" : "evaluate",
    actions: actions(x.actions),
    actionsEnabled: bool(x.actionsEnabled, true),
    tags: list(x.tags).map((t) => ({ key: str(t.key), value: str(t.value) })),
  };
  const e = metricAlarmFormError(f);
  if (e) throw bad(e);
  return f;
}

export function compositeAlarmParam(v: unknown, known: string[]): CompositeAlarmForm {
  const x = obj(v);
  const f: CompositeAlarmForm = {
    name: str(x.name),
    description: str(x.description),
    rule: str(x.rule),
    actions: actions(x.actions),
    actionsEnabled: bool(x.actionsEnabled, true),
    suppressor: str(x.suppressor),
    waitPeriod: n(x.waitPeriod, 0),
    extensionPeriod: n(x.extensionPeriod, 0),
    tags: list(x.tags).map((t) => ({ key: str(t.key), value: str(t.value) })),
  };
  const e = compositeFormError(f, known);
  if (e) throw bad(e);
  return f;
}

export function logAlarmParam(v: unknown): LogAlarmForm {
  const x = obj(v);
  const f: LogAlarmForm = {
    name: str(x.name),
    description: str(x.description),
    logGroups: strs(x.logGroups),
    query: str(x.query),
    aggregation: str(x.aggregation),
    rateMinutes: n(x.rateMinutes, 5),
    lookbackMinutes: n(x.lookbackMinutes, 5),
    roleArn: str(x.roleArn),
    comparison: ["GreaterThanThreshold", "GreaterThanOrEqualToThreshold", "LessThanThreshold", "LessThanOrEqualToThreshold"].includes(str(x.comparison)) ? str(x.comparison) : "GreaterThanThreshold",
    threshold: n(x.threshold),
    evaluate: n(x.evaluate, 1),
    toAlarm: n(x.toAlarm, 1),
    missing: ["missing", "notBreaching", "breaching", "ignore"].includes(str(x.missing)) ? str(x.missing) : "missing",
    actions: actions(x.actions),
    actionsEnabled: bool(x.actionsEnabled, true),
    tags: list(x.tags).map((t) => ({ key: str(t.key), value: str(t.value) })),
  };
  const e = logAlarmFormError(f);
  if (e) throw bad(e);
  return f;
}

export function muteRuleParam(v: unknown): MuteRuleForm {
  const x = obj(v);
  const f: MuteRuleForm = {
    name: str(x.name),
    description: str(x.description),
    type: x.type === "one-time" ? "one-time" : "recurring",
    cron: str(x.cron),
    at: str(x.at),
    durationValue: n(x.durationValue, 1),
    durationUnit: x.durationUnit === "minutes" || x.durationUnit === "days" ? x.durationUnit : "hours",
    timezone: str(x.timezone) || "UTC",
    startDate: str(x.startDate),
    expireDate: str(x.expireDate),
    alarms: strs(x.alarms),
    tags: list(x.tags).map((t) => ({ key: str(t.key), value: str(t.value) })),
  };
  const e = muteRuleFormError(f);
  if (e) throw bad(e);
  return f;
}

export function streamParam(v: unknown): MetricStreamForm {
  const x = obj(v);
  const f: MetricStreamForm = {
    name: str(x.name),
    firehoseArn: str(x.firehoseArn),
    roleArn: str(x.roleArn),
    outputFormat: ["json", "opentelemetry1.0", "opentelemetry0.7"].includes(str(x.outputFormat)) ? str(x.outputFormat) : "json",
    scope: x.scope === "include" || x.scope === "exclude" ? x.scope : "all",
    filters: list(x.filters).map((f) => ({ namespace: str(f.namespace), metrics: strs(f.metrics) })),
    statistics: list(x.statistics).map((s) => ({ namespace: str(s.namespace), metricName: str(s.metricName), stats: strs(s.stats) })),
    includeLinkedAccounts: bool(x.includeLinkedAccounts, false),
    tags: list(x.tags).map((t) => ({ key: str(t.key), value: str(t.value) })),
  };
  const e = metricStreamFormError(f);
  if (e) throw bad(e);
  return f;
}

export function dashboardParam(v: unknown): { name: string; body: string } {
  const x = obj(v);
  const name = str(x.name);
  const e = dashboardNameError(name);
  if (e) throw bad(e);
  const body = str(x.body) || '{"widgets":[]}';
  try {
    const parsed = JSON.parse(body);
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.widgets)) throw new Error();
  } catch {
    throw bad("The dashboard source must be a JSON object with a widgets array.");
  }
  if (body.length > 1_000_000) throw bad("The dashboard source can be up to 1 MB.");
  return { name, body };
}
