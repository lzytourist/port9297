/** CloudWatch (metrics, alarms, dashboards, metric streams): shapes and checks shared by the pages and the server routes. */

import { s3TagsError } from "@/lib/s3";

export interface TagPair {
  key: string;
  value: string;
}
export const MAX_TAGS = 50;
export const tagsError = (tags: TagPair[]) => s3TagsError(tags, MAX_TAGS);

// ---------- Metrics ----------

export interface Dimension {
  name: string;
  value: string;
}

export interface MetricId {
  namespace: string;
  metricName: string;
  dimensions: Dimension[];
}

export const STATISTICS = ["Average", "Minimum", "Maximum", "Sum", "SampleCount", "p50", "p90", "p95", "p99", "p99.9"];
export const PERIODS = [
  { value: 1, label: "1 second" },
  { value: 5, label: "5 seconds" },
  { value: 10, label: "10 seconds" },
  { value: 30, label: "30 seconds" },
  { value: 60, label: "1 minute" },
  { value: 300, label: "5 minutes" },
  { value: 900, label: "15 minutes" },
  { value: 3600, label: "1 hour" },
  { value: 21600, label: "6 hours" },
  { value: 86400, label: "1 day" },
  { value: 604800, label: "7 days" },
  { value: 2592000, label: "30 days" },
];
export const periodLabel = (s: number) => PERIODS.find((p) => p.value === s)?.label ?? `${s} seconds`;

/** A statistic CloudWatch understands: the five standard ones, or a percentile such as p95 or p99.9. */
export const isStatistic = (s: string) => ["Average", "Minimum", "Maximum", "Sum", "SampleCount"].includes(s) || /^(p|tm|wm|tc|ts|pr)\d{1,2}(\.\d{1,2})?$/.test(s) || /^(TM|WM|TC|TS|PR)\(.+\)$/.test(s);
export const isExtendedStatistic = (s: string) => isStatistic(s) && !["Average", "Minimum", "Maximum", "Sum", "SampleCount"].includes(s);

/** A row of "Graphed metrics": a metric, or an expression (math, SEARCH, ANOMALY_DETECTION_BAND, or a Metrics Insights SELECT). */
export type GraphRow =
  | ({ kind: "metric"; id: string; stat: string; period: number; label: string; visible: boolean; yAxis: "left" | "right"; color?: string } & MetricId)
  | { kind: "expression"; id: string; expression: string; period?: number; label: string; visible: boolean; yAxis: "left" | "right"; color?: string };

export type View = "timeSeries" | "stacked" | "singleValue" | "gauge" | "bar" | "pie";
export const VIEWS: { value: View; label: string }[] = [
  { value: "timeSeries", label: "Line" },
  { value: "stacked", label: "Stacked area" },
  { value: "singleValue", label: "Number" },
  { value: "gauge", label: "Gauge" },
  { value: "bar", label: "Bar" },
  { value: "pie", label: "Pie" },
];

export interface HorizontalAnnotation {
  label: string;
  value: number;
  /** "between" uses value and value2. */
  fill: "none" | "above" | "below" | "between";
  value2?: number;
  yAxis: "left" | "right";
  visible: boolean;
}

export interface Graph {
  title: string;
  view: View;
  rows: GraphRow[];
  annotations: HorizontalAnnotation[];
  yAxis: { left: { min?: number; max?: number; label?: string }; right: { min?: number; max?: number; label?: string } };
  legend: "bottom" | "right" | "hidden";
}

export const emptyGraph = (): Graph => ({ title: "Untitled graph", view: "timeSeries", rows: [], annotations: [], yAxis: { left: {}, right: {} }, legend: "bottom" });

/** Expression IDs: a lowercase letter, then letters, digits and underscores. */
export const idError = (id: string) => (/^[a-z][a-zA-Z0-9_]*$/.test(id) ? null : "An ID starts with a lowercase letter and has only letters, numbers and underscores.");

/** The next free id with the given prefix: m1, m2... or e1, e2... */
export function nextId(rows: { id: string }[], prefix: "m" | "e" | "ad" | "q"): string {
  let n = 1;
  while (rows.some((r) => r.id === `${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

export const metricKey = (m: MetricId) => [m.namespace, m.metricName, ...[...m.dimensions].sort((a, b) => a.name.localeCompare(b.name)).flatMap((d) => [d.name, d.value])].join("\u0000");
export const dimensionSetName = (names: string[]) => (names.length ? [...names].sort().join(", ") : "Metrics with no dimensions");

export function metricLabel(m: MetricId): string {
  return m.dimensions.length ? `${m.metricName} ${m.dimensions.map((d) => d.value).join(" ")}` : m.metricName;
}

export const isAnomalyBand = (e: string) => /^\s*ANOMALY_DETECTION_BAND\s*\(/i.test(e);
export const isInsightsQuery = (e: string) => /^\s*SELECT\s/i.test(e);

/** ANOMALY_DETECTION_BAND(m1, 2) → { metricId: "m1", width: 2 }. */
export function parseBand(e: string): { metricId: string; width: number } | null {
  const m = /^\s*ANOMALY_DETECTION_BAND\s*\(\s*([a-z][a-zA-Z0-9_]*)\s*(?:,\s*([0-9.]+)\s*)?\)\s*$/i.exec(e);
  return m ? { metricId: m[1], width: m[2] ? Number(m[2]) : 2 } : null;
}

export function graphError(g: Graph): string | null {
  const ids = new Set<string>();
  for (const r of g.rows) {
    const e = idError(r.id);
    if (e) return `${r.id}: ${e}`;
    if (ids.has(r.id)) return `The ID ${r.id} is used more than once.`;
    ids.add(r.id);
    if (r.kind === "metric") {
      if (!isStatistic(r.stat)) return `${r.id}: "${r.stat}" isn't a statistic.`;
      if (!(r.period >= 1)) return `${r.id}: choose a period.`;
    } else if (!r.expression.trim()) return `${r.id}: enter an expression.`;
  }
  if (g.rows.length > 500) return "A graph can have up to 500 metrics and expressions.";
  return null;
}

// ---------- Time ranges ----------

export type TimeRange = { type: "relative"; minutes: number } | { type: "absolute"; start: string; end: string };

export const RELATIVE_RANGES = [
  { key: "1h", minutes: 60 },
  { key: "3h", minutes: 180 },
  { key: "12h", minutes: 720 },
  { key: "1d", minutes: 1440 },
  { key: "3d", minutes: 4320 },
  { key: "1w", minutes: 10080 },
];

export function resolveRange(r: TimeRange, now = Date.now()): { start: Date; end: Date } {
  if (r.type === "absolute") return { start: new Date(r.start), end: new Date(r.end) };
  return { start: new Date(now - r.minutes * 60_000), end: new Date(now) };
}

/** The console's automatic period: roughly a few hundred points per line. */
export function autoPeriod(r: TimeRange): number {
  const { start, end } = resolveRange(r, 0);
  const minutes = (end.getTime() - start.getTime()) / 60_000;
  if (minutes <= 180) return 60;
  if (minutes <= 1440) return 300;
  if (minutes <= 4320) return 900;
  return 3600;
}

/** Dashboard `start` values: -PT3H, -P1D, -P1W... → minutes. */
export function parseRelative(v: string): number | null {
  const m = /^-P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(v);
  if (!m || v === "-P" || v === "-PT") return null;
  const [w, d, h, min] = m.slice(1).map((x) => Number(x ?? 0));
  const total = w * 10080 + d * 1440 + h * 60 + min;
  return total > 0 ? total : null;
}

export function formatRelative(minutes: number): string {
  if (minutes % 10080 === 0) return `-P${minutes / 10080}W`;
  if (minutes % 1440 === 0) return `-P${minutes / 1440}D`;
  if (minutes % 60 === 0) return `-PT${minutes / 60}H`;
  return `-PT${minutes}M`;
}

// ---------- Dashboard body ----------

export type Widget =
  | { type: "metric"; x: number; y: number; width: number; height: number; graph: Graph; region: string; stat?: string; period?: number }
  | { type: "text"; x: number; y: number; width: number; height: number; markdown: string; background: "solid" | "transparent" }
  | { type: "alarm"; x: number; y: number; width: number; height: number; title: string; alarms: string[]; sortBy: "default" | "stateUpdatedTimestamp"; states: string[] }
  | { type: "log"; x: number; y: number; width: number; height: number; title: string; region: string; query: string; view: "table" | "timeSeries" | "bar" | "pie" }
  /** Widget types this console can't edit are kept as they are. */
  | { type: "other"; x: number; y: number; width: number; height: number; raw: Record<string, unknown> };

export interface DashboardBody {
  widgets: Widget[];
  start?: string;
  end?: string;
  periodOverride?: "auto" | "inherit";
  /** Unknown top-level fields (variables...), kept as they are. */
  extra: Record<string, unknown>;
}

const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** The `metrics` array of a metric widget → graph rows. "." repeats the previous entry's value. */
export function rowsFromWidgetMetrics(metrics: unknown[], defaults: { stat: string; period: number }): GraphRow[] {
  const rows: GraphRow[] = [];
  let prev: string[] = [];
  metrics.forEach((entry, i) => {
    if (!Array.isArray(entry)) return;
    const opts = rec(entry.find((x) => x && typeof x === "object"));
    const parts = entry.filter((x) => typeof x === "string") as string[];
    const label = str(opts.label);
    const common = { label, visible: opts.visible !== false, yAxis: (opts.yAxis === "right" ? "right" : "left") as "left" | "right", color: str(opts.color) || undefined };
    if (opts.expression !== undefined) {
      rows.push({ kind: "expression", id: str(opts.id, `e${i + 1}`), expression: str(opts.expression), period: typeof opts.period === "number" ? opts.period : undefined, ...common });
      return;
    }
    const resolved = parts.map((p, j) => (p === "." ? (prev[j] ?? "") : p));
    prev = resolved;
    const [namespace, metricName, ...dims] = resolved;
    const dimensions: Dimension[] = [];
    for (let j = 0; j + 1 < dims.length; j += 2) dimensions.push({ name: dims[j], value: dims[j + 1] });
    rows.push({ kind: "metric", id: str(opts.id, `m${i + 1}`), namespace: namespace ?? "", metricName: metricName ?? "", dimensions, stat: str(opts.stat, defaults.stat), period: num(opts.period, defaults.period), ...common });
  });
  return rows;
}

export function rowsToWidgetMetrics(rows: GraphRow[]): unknown[] {
  return rows.map((r) => {
    const opts: Record<string, unknown> = { id: r.id };
    if (r.label) opts.label = r.label;
    if (!r.visible) opts.visible = false;
    if (r.yAxis === "right") opts.yAxis = "right";
    if (r.color) opts.color = r.color;
    if (r.kind === "expression") {
      if (r.period) opts.period = r.period;
      return [{ expression: r.expression, ...opts }];
    }
    return [r.namespace, r.metricName, ...r.dimensions.flatMap((d) => [d.name, d.value]), { ...opts, stat: r.stat, period: r.period }];
  });
}

const VIEW_OF: Record<string, View> = { timeSeries: "timeSeries", singleValue: "singleValue", gauge: "gauge", bar: "bar", pie: "pie" };

export function parseDashboardBody(json: string): DashboardBody {
  let raw: Record<string, unknown>;
  try {
    raw = rec(JSON.parse(json || "{}"));
  } catch {
    raw = {};
  }
  const { widgets, start, end, periodOverride, ...extra } = raw;
  return {
    widgets: (Array.isArray(widgets) ? widgets : []).map((w) => parseWidget(rec(w))),
    start: typeof start === "string" ? start : undefined,
    end: typeof end === "string" ? end : undefined,
    periodOverride: periodOverride === "inherit" ? "inherit" : periodOverride === "auto" ? "auto" : undefined,
    extra,
  };
}

function parseWidget(w: Record<string, unknown>): Widget {
  const box = { x: num(w.x, 0), y: num(w.y, 0), width: num(w.width, 6), height: num(w.height, 6) };
  const p = rec(w.properties);
  if (w.type === "text") return { type: "text", ...box, markdown: str(p.markdown), background: p.background === "transparent" ? "transparent" : "solid" };
  if (w.type === "alarm")
    return { type: "alarm", ...box, title: str(p.title), alarms: (Array.isArray(p.alarms) ? p.alarms : []).filter((a): a is string => typeof a === "string"), sortBy: p.sortBy === "stateUpdatedTimestamp" ? "stateUpdatedTimestamp" : "default", states: (Array.isArray(p.states) ? p.states : []).filter((s): s is string => typeof s === "string") };
  if (w.type === "log") return { type: "log", ...box, title: str(p.title), region: str(p.region, "us-east-1"), query: str(p.query), view: (["timeSeries", "bar", "pie"].includes(str(p.view)) ? p.view : "table") as "table" };
  if (w.type === "metric" && !rec(p.annotations).alarms) {
    const stat = str(p.stat, "Average");
    const period = num(p.period, 300);
    const yAxis = rec(p.yAxis);
    const axis = (a: unknown) => {
      const o = rec(a);
      return { min: typeof o.min === "number" ? o.min : undefined, max: typeof o.max === "number" ? o.max : undefined, label: typeof o.label === "string" ? o.label : undefined };
    };
    const horizontal = Array.isArray(rec(p.annotations).horizontal) ? (rec(p.annotations).horizontal as unknown[]) : [];
    const annotations: HorizontalAnnotation[] = horizontal.flatMap((a): HorizontalAnnotation[] => {
      if (Array.isArray(a) && a.length === 2) {
        const [lo, hi] = a.map(rec);
        return [{ label: str(lo.label), value: num(lo.value, 0), value2: num(hi.value, 0), fill: "between", yAxis: lo.yAxis === "right" ? "right" : "left", visible: lo.visible !== false }];
      }
      const o = rec(a);
      return [{ label: str(o.label), value: num(o.value, 0), fill: o.fill === "above" || o.fill === "below" ? o.fill : "none", yAxis: o.yAxis === "right" ? "right" : "left", visible: o.visible !== false }];
    });
    const view: View = p.stacked === true && (p.view ?? "timeSeries") === "timeSeries" ? "stacked" : (VIEW_OF[str(p.view, "timeSeries")] ?? "timeSeries");
    const legend = rec(p.legend).position;
    return {
      type: "metric",
      ...box,
      region: str(p.region, "us-east-1"),
      stat,
      period,
      graph: {
        title: str(p.title),
        view,
        rows: rowsFromWidgetMetrics(Array.isArray(p.metrics) ? p.metrics : [], { stat, period }),
        annotations,
        yAxis: { left: axis(yAxis.left), right: axis(yAxis.right) },
        legend: legend === "right" || legend === "hidden" ? legend : "bottom",
      },
    };
  }
  return { type: "other", ...box, raw: w };
}

export function widgetToJson(w: Widget): Record<string, unknown> {
  const box = { x: w.x, y: w.y, width: w.width, height: w.height };
  if (w.type === "other") return { ...w.raw, ...box };
  if (w.type === "text") return { type: "text", ...box, properties: { markdown: w.markdown, ...(w.background === "transparent" ? { background: "transparent" } : {}) } };
  if (w.type === "alarm") return { type: "alarm", ...box, properties: { title: w.title, alarms: w.alarms, ...(w.sortBy !== "default" ? { sortBy: w.sortBy } : {}), ...(w.states.length ? { states: w.states } : {}) } };
  if (w.type === "log") return { type: "log", ...box, properties: { title: w.title, region: w.region, query: w.query, view: w.view } };
  return { type: "metric", ...box, properties: graphProperties(w.graph, w.region, w.stat, w.period) };
}

/** A metric widget's `properties` (also the input of GetMetricWidgetImage). */
export function graphProperties(g: Graph, region: string, stat?: string, period?: number): Record<string, unknown> {
  const axis = (a: { min?: number; max?: number; label?: string }) => Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined && v !== ""));
  const yAxis = { left: axis(g.yAxis.left), right: axis(g.yAxis.right) };
  const horizontal = g.annotations.map((a) =>
    a.fill === "between"
      ? [{ label: a.label, value: a.value, yAxis: a.yAxis, ...(a.visible ? {} : { visible: false }) }, { value: a.value2 ?? a.value }]
      : { label: a.label, value: a.value, ...(a.fill !== "none" ? { fill: a.fill } : {}), yAxis: a.yAxis, ...(a.visible ? {} : { visible: false }) },
  );
  return {
    title: g.title,
    view: g.view === "stacked" ? "timeSeries" : g.view,
    stacked: g.view === "stacked",
    region,
    ...(stat ? { stat } : {}),
    ...(period ? { period } : {}),
    metrics: rowsToWidgetMetrics(g.rows),
    ...(horizontal.length ? { annotations: { horizontal } } : {}),
    ...(Object.keys(yAxis.left).length || Object.keys(yAxis.right).length ? { yAxis } : {}),
    ...(g.legend !== "bottom" ? { legend: { position: g.legend } } : {}),
  };
}

export function dashboardBodyJson(b: DashboardBody): string {
  return JSON.stringify({ ...b.extra, ...(b.start ? { start: b.start } : {}), ...(b.end ? { end: b.end } : {}), ...(b.periodOverride ? { periodOverride: b.periodOverride } : {}), widgets: b.widgets.map(widgetToJson) });
}

// ---------- Dashboard layout (24-column grid) ----------

export const GRID_COLUMNS = 24;

const overlaps = (a: Widget, b: Widget) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** After moving or resizing `moved`, push the widgets it overlaps down, and keep everything inside the grid. */
export function settleLayout(widgets: Widget[], moved: number): Widget[] {
  const out = widgets.map((w) => ({ ...w, width: Math.min(Math.max(w.width, 1), GRID_COLUMNS), height: Math.max(w.height, 1) })) as Widget[];
  out.forEach((w) => {
    w.x = Math.min(Math.max(w.x, 0), GRID_COLUMNS - w.width);
    w.y = Math.max(w.y, 0);
  });
  const order = [moved, ...out.map((_, i) => i).filter((i) => i !== moved).sort((a, b) => out[a].y - out[b].y || out[a].x - out[b].x)];
  const placed: Widget[] = [];
  for (const i of order) {
    const w = out[i];
    while (placed.some((p) => overlaps(p, w))) w.y++;
    placed.push(w);
  }
  return out;
}

/** Where a new widget goes: below everything, full rows of `width` side by side. */
export function nextSlot(widgets: Widget[], width: number, height: number): { x: number; y: number; width: number; height: number } {
  const bottom = widgets.reduce((m, w) => Math.max(m, w.y + w.height), 0);
  const lastRow = widgets.filter((w) => w.y + w.height === bottom);
  const right = lastRow.reduce((m, w) => Math.max(m, w.x + w.width), 0);
  if (lastRow.length && right + width <= GRID_COLUMNS) {
    const top = Math.min(...lastRow.map((w) => w.y));
    const fits = !widgets.some((w) => overlaps(w, { type: "text", x: right, y: top, width, height, markdown: "", background: "solid" }));
    if (fits) return { x: right, y: top, width, height };
  }
  return { x: 0, y: bottom, width, height };
}

/** Dashboard names: letters, digits, dashes and underscores, up to 255. */
export function dashboardNameError(name: string): string | null {
  if (!name) return "Enter a dashboard name.";
  if (name.length > 255) return "The name can have up to 255 characters.";
  if (!/^[A-Za-z0-9_-]+$/.test(name)) return "The name can contain only alphanumerics, dash (-) and underscore (_).";
  return null;
}

// ---------- Alarms ----------

export type AlarmState = "OK" | "ALARM" | "INSUFFICIENT_DATA";
export const STATE_LABELS: Record<string, string> = { OK: "OK", ALARM: "In alarm", INSUFFICIENT_DATA: "Insufficient data" };
export type AlarmType = "MetricAlarm" | "CompositeAlarm" | "LogAlarm";
export const TYPE_LABELS: Record<AlarmType, string> = { MetricAlarm: "Metric alarm", CompositeAlarm: "Composite alarm", LogAlarm: "Log alarm" };

export const COMPARISONS = [
  { value: "GreaterThanThreshold", label: "Greater", symbol: ">" },
  { value: "GreaterThanOrEqualToThreshold", label: "Greater/Equal", symbol: ">=" },
  { value: "LessThanOrEqualToThreshold", label: "Lower/Equal", symbol: "<=" },
  { value: "LessThanThreshold", label: "Lower", symbol: "<" },
];
export const BAND_COMPARISONS = [
  { value: "LessThanLowerOrGreaterThanUpperThreshold", label: "Outside of the band", description: "Greater than the upper band or lower than the lower band" },
  { value: "GreaterThanUpperThreshold", label: "Greater than the band", description: "Greater than the upper band" },
  { value: "LessThanLowerThreshold", label: "Lower than the band", description: "Lower than the lower band" },
];
export const MISSING_DATA = [
  { value: "missing", label: "Treat missing data as missing" },
  { value: "notBreaching", label: "Treat missing data as good (not breaching threshold)" },
  { value: "breaching", label: "Treat missing data as bad (breaching threshold)" },
  { value: "ignore", label: "Treat missing data as ignore (maintain the alarm state)" },
];

export function conditionText(a: { comparison: string; threshold?: number; thresholdMetricId?: string; evaluationPeriods: number; datapointsToAlarm?: number; periodSeconds?: number; subject: string }): string {
  const cmp = COMPARISONS.find((c) => c.value === a.comparison);
  const band = BAND_COMPARISONS.find((c) => c.value === a.comparison);
  const n = a.evaluationPeriods;
  const m = a.datapointsToAlarm ?? n;
  const span = a.periodSeconds ? ` for ${m} datapoint${m === 1 ? "" : "s"} within ${durationText(n * a.periodSeconds)}` : ` for ${m} out of ${n} datapoints`;
  if (band) return `${a.subject} ${band.label.toLowerCase().replace("of the band", "the band")}${span}`;
  return `${a.subject} ${cmp?.symbol ?? a.comparison} ${a.threshold}${span}`;
}

export function durationText(seconds: number): string {
  if (seconds % 86400 === 0) return `${seconds / 86400} day${seconds === 86400 ? "" : "s"}`;
  if (seconds % 3600 === 0) return `${seconds / 3600} hour${seconds === 3600 ? "" : "s"}`;
  if (seconds % 60 === 0) return `${seconds / 60} minute${seconds === 60 ? "" : "s"}`;
  return `${seconds} seconds`;
}

export type ActionKind = "sns" | "lambda" | "ec2";
export interface AlarmAction {
  state: AlarmState;
  kind: ActionKind;
  /** SNS topic ARN, Lambda function ARN, or the EC2 action (stop, terminate, reboot, recover). */
  target: string;
}

export const EC2_ACTIONS = [
  { value: "recover", label: "Recover this instance" },
  { value: "stop", label: "Stop this instance" },
  { value: "terminate", label: "Terminate this instance" },
  { value: "reboot", label: "Reboot this instance" },
];
export const ec2ActionArn = (action: string, region: string) => `arn:aws:automate:${region}:ec2:${action}`;

/** Splits an alarm's action ARNs into the console's action kinds. */
export function actionsOf(lists: { ALARM: string[]; OK: string[]; INSUFFICIENT_DATA: string[] }): AlarmAction[] {
  return (Object.keys(lists) as AlarmState[]).flatMap((state) =>
    lists[state].map((arn): AlarmAction => {
      if (arn.startsWith("arn:aws:automate:")) return { state, kind: "ec2", target: arn.split(":").pop() ?? arn };
      if (arn.includes(":lambda:")) return { state, kind: "lambda", target: arn };
      return { state, kind: "sns", target: arn };
    }),
  );
}

export function actionLists(actions: AlarmAction[], region: string) {
  const lists: Record<AlarmState, string[]> = { ALARM: [], OK: [], INSUFFICIENT_DATA: [] };
  for (const a of actions) {
    const arn = a.kind === "ec2" ? ec2ActionArn(a.target, region) : a.target;
    if (arn && !lists[a.state].includes(arn)) lists[a.state].push(arn);
  }
  return lists;
}

export function actionsError(actions: AlarmAction[]): string | null {
  for (const a of actions) {
    if (!a.target) return a.kind === "sns" ? "Choose an SNS topic for each notification, or remove it." : a.kind === "lambda" ? "Choose a Lambda function for each Lambda action, or remove it." : "Choose an EC2 action, or remove it.";
    if (a.kind === "sns" && !/^arn:aws:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_.-]+$/.test(a.target)) return `"${a.target}" isn't an SNS topic ARN.`;
    if (a.kind === "lambda" && !/^arn:aws:lambda:[a-z0-9-]+:\d{12}:function:[A-Za-z0-9_-]+(:[A-Za-z0-9$_-]+)?$/.test(a.target)) return `"${a.target}" isn't a Lambda function ARN.`;
  }
  for (const s of ["ALARM", "OK", "INSUFFICIENT_DATA"] as AlarmState[]) if (actions.filter((a) => a.state === s).length > 5) return `An alarm can have up to 5 actions for the ${STATE_LABELS[s]} state.`;
  return null;
}

export function alarmNameError(name: string): string | null {
  if (!name.trim()) return "Enter an alarm name.";
  if (name.length > 255) return "The name can have up to 255 characters.";
  if (/[\u0000-\u001f\u007f]/.test(name)) return "The name can't contain control characters.";
  return null;
}
export const descriptionError = (d: string) => (d.length > 1024 ? "The description can have up to 1024 characters." : null);

/** Metric alarm: what the Create alarm wizard collects. */
export interface MetricAlarmForm {
  name: string;
  description: string;
  /** The rows chosen in "Select metric". The alarm watches `returnId`. */
  rows: GraphRow[];
  returnId: string;
  thresholdType: "static" | "anomaly";
  comparison: string;
  threshold: number;
  bandWidth: number;
  evaluationPeriods: number;
  datapointsToAlarm: number;
  missing: string;
  /** Percentiles with low samples: "evaluate" or "ignore". */
  lowSample: "evaluate" | "ignore";
  actions: AlarmAction[];
  actionsEnabled: boolean;
  tags: TagPair[];
}

export const defaultMetricAlarmForm = (): MetricAlarmForm => ({
  name: "",
  description: "",
  rows: [],
  returnId: "",
  thresholdType: "static",
  comparison: "GreaterThanThreshold",
  threshold: NaN,
  bandWidth: 2,
  evaluationPeriods: 1,
  datapointsToAlarm: 1,
  missing: "missing",
  lowSample: "evaluate",
  actions: [],
  actionsEnabled: true,
  tags: [],
});

/** The row an alarm watches, and the period it evaluates. */
export function alarmPeriod(f: Pick<MetricAlarmForm, "rows" | "returnId">): number {
  const r = f.rows.find((x) => x.id === f.returnId);
  if (!r) return 300;
  if (r.kind === "metric") return r.period;
  return r.period ?? f.rows.find((x): x is Extract<GraphRow, { kind: "metric" }> => x.kind === "metric")?.period ?? 300;
}

export function alarmPeriodError(seconds: number): string | null {
  return [10, 20, 30].includes(seconds) || (seconds >= 60 && seconds % 60 === 0) ? null : "Period must be 10, 20, 30 or a multiple of 60 seconds.";
}

export function metricStepError(f: MetricAlarmForm): string | null {
  if (!f.rows.length || !f.returnId) return "Select a metric.";
  const g = graphError({ ...emptyGraph(), rows: f.rows });
  if (g) return g;
  const r = f.rows.find((x) => x.id === f.returnId);
  if (!r) return "Choose the metric or expression the alarm watches.";
  if (r.kind === "expression" && /SEARCH\s*\(/i.test(r.expression)) return "An alarm can't use a SEARCH expression. Use a Metrics Insights query to alarm on several time series.";
  if (f.rows.length > 10) return "An alarm on metric math can use up to 10 metrics and expressions.";
  const period = alarmPeriodError(alarmPeriod(f));
  if (period) return period;
  if (f.thresholdType === "static" && !Number.isFinite(f.threshold)) return "Enter a threshold value.";
  if (f.thresholdType === "anomaly") {
    if (!(f.bandWidth > 0)) return "Enter an anomaly detection threshold greater than 0.";
    if (r.kind === "expression" && isInsightsQuery(r.expression)) return "Anomaly detection isn't available for Metrics Insights queries.";
  }
  if (!(f.evaluationPeriods >= 1)) return "Enter the number of datapoints to evaluate.";
  if (!(f.datapointsToAlarm >= 1) || f.datapointsToAlarm > f.evaluationPeriods) return "Datapoints to alarm must be between 1 and the number of evaluated datapoints.";
  if (f.evaluationPeriods * alarmPeriod(f) > 86400 * 7) return "The evaluation range (datapoints × period) can be at most 7 days.";
  return null;
}

export function metricAlarmFormError(f: MetricAlarmForm): string | null {
  return metricStepError(f) ?? actionsError(f.actions) ?? alarmNameError(f.name) ?? descriptionError(f.description) ?? tagsError(f.tags);
}

/** Composite alarm rules: ALARM("x"), OK("x"), INSUFFICIENT_DATA("x"), TRUE, FALSE with AND, OR, NOT and parentheses. */
export function compositeRuleError(rule: string, known?: string[]): string | null {
  const r = rule.trim();
  if (!r) return "Enter the conditions of the composite alarm.";
  if (r.length > 10240) return "The rule can have up to 10240 characters.";
  const tokens = r.match(/(ALARM|OK|INSUFFICIENT_DATA)\s*\(\s*("(?:[^"\\]|\\.)*"|[^()\s]+)\s*\)|\bAND\b|\bOR\b|\bNOT\b|\bTRUE\b|\bFALSE\b|\(|\)|\S+/g) ?? [];
  let depth = 0;
  let expectOperand = true;
  const names: string[] = [];
  for (const t of tokens) {
    if (t === "(") {
      if (!expectOperand) return "Put AND or OR between conditions.";
      depth++;
    } else if (t === ")") {
      if (expectOperand || --depth < 0) return "The parentheses don't match.";
    } else if (t === "AND" || t === "OR") {
      if (expectOperand) return `"${t}" needs a condition before it.`;
      expectOperand = true;
    } else if (t === "NOT") {
      if (!expectOperand) return "Put AND or OR before NOT.";
    } else if (/^(ALARM|OK|INSUFFICIENT_DATA)\s*\(/.test(t) || t === "TRUE" || t === "FALSE") {
      if (!expectOperand) return "Put AND or OR between conditions.";
      const m = /\(\s*"?(.*?)"?\s*\)$/.exec(t);
      if (m) names.push(m[1]);
      expectOperand = false;
    } else return `"${t}" isn't valid in an alarm rule. Use ALARM("name"), OK("name") or INSUFFICIENT_DATA("name"), joined with AND, OR and NOT.`;
  }
  if (depth !== 0) return "The parentheses don't match.";
  if (expectOperand) return "The rule ends with an operator.";
  if (known) {
    const missing = names.find((n) => !known.includes(n) && !n.startsWith("arn:"));
    if (missing) return `There's no alarm named "${missing}".`;
  }
  return null;
}

/** The alarm names a composite rule refers to. */
export const ruleAlarms = (rule: string) => [...rule.matchAll(/(?:ALARM|OK|INSUFFICIENT_DATA)\s*\(\s*"?([^"()]+?)"?\s*\)/g)].map((m) => m[1].replace(/^arn:aws:cloudwatch:[^:]+:\d+:alarm:/, ""));

export interface CompositeAlarmForm {
  name: string;
  description: string;
  rule: string;
  actions: AlarmAction[];
  actionsEnabled: boolean;
  suppressor: string;
  waitPeriod: number;
  extensionPeriod: number;
  tags: TagPair[];
}

export function compositeFormError(f: CompositeAlarmForm, known?: string[]): string | null {
  return (
    compositeRuleError(f.rule, known) ??
    actionsError(f.actions.filter((a) => a.kind !== "ec2")) ??
    (f.suppressor && !(f.waitPeriod >= 0) ? "Enter a wait period in seconds." : null) ??
    (f.suppressor && !(f.extensionPeriod >= 0) ? "Enter an extension period in seconds." : null) ??
    alarmNameError(f.name) ??
    (f.suppressor === f.name && f.name ? "An alarm can't suppress its own actions." : null) ??
    descriptionError(f.description) ??
    tagsError(f.tags)
  );
}

/** Log alarm: a scheduled Logs Insights query whose results are compared with a threshold. */
export interface LogAlarmForm {
  name: string;
  description: string;
  logGroups: string[];
  query: string;
  aggregation: string;
  /** Run every N minutes. */
  rateMinutes: number;
  /** Look back this many minutes on each run. */
  lookbackMinutes: number;
  roleArn: string;
  comparison: string;
  threshold: number;
  evaluate: number;
  toAlarm: number;
  missing: string;
  actions: AlarmAction[];
  actionsEnabled: boolean;
  tags: TagPair[];
}

export function logAlarmFormError(f: LogAlarmForm): string | null {
  if (!f.logGroups.length) return "Choose at least one log group.";
  if (f.logGroups.length > 50) return "Choose up to 50 log groups.";
  if (!f.query.trim()) return "Enter a query.";
  if (f.query.length > 10000) return "The query can have up to 10,000 characters.";
  if (!f.aggregation.trim()) return "Enter an aggregation expression, such as count(*).";
  if (!(f.rateMinutes >= 1) || !Number.isInteger(f.rateMinutes)) return "Enter how often the query runs, in whole minutes.";
  if (!(f.lookbackMinutes >= 1) || f.lookbackMinutes * 60 > 2592000) return "The query time range must be between 1 minute and 30 days.";
  if (!/^arn:aws:iam::\d{12}:role\/.+$/.test(f.roleArn)) return "Choose the IAM role that runs the scheduled query.";
  if (!Number.isFinite(f.threshold)) return "Enter a threshold value.";
  if (!(f.evaluate >= 1 && f.evaluate <= 100)) return "Query results to evaluate must be between 1 and 100.";
  if (!(f.toAlarm >= 1) || f.toAlarm > f.evaluate) return "Query results to alarm must be between 1 and the number evaluated.";
  return actionsError(f.actions.filter((a) => a.kind !== "ec2")) ?? alarmNameError(f.name) ?? descriptionError(f.description) ?? tagsError(f.tags);
}

// ---------- Alarm mute rules ----------

export interface MuteRuleForm {
  name: string;
  description: string;
  type: "recurring" | "one-time";
  /** Recurring: a five-field cron expression (minute hour day-of-month month day-of-week). */
  cron: string;
  /** One-time: yyyy-MM-ddThh:mm. */
  at: string;
  durationValue: number;
  durationUnit: "minutes" | "hours" | "days";
  timezone: string;
  startDate: string;
  expireDate: string;
  alarms: string[];
  tags: TagPair[];
}

export function muteDuration(value: number, unit: MuteRuleForm["durationUnit"]): string {
  if (unit === "days") return `P${value}D`;
  if (unit === "hours") return `PT${value}H`;
  return `PT${value}M`;
}

export function parseMuteDuration(d: string): { value: number; unit: MuteRuleForm["durationUnit"] } {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(d);
  if (!m) return { value: 1, unit: "hours" };
  const [days, hours, minutes] = m.slice(1).map((x) => Number(x ?? 0));
  const total = days * 1440 + hours * 60 + minutes;
  if (total % 1440 === 0) return { value: total / 1440, unit: "days" };
  if (total % 60 === 0) return { value: total / 60, unit: "hours" };
  return { value: total, unit: "minutes" };
}

const CRON_FIELD = /^(\*|[0-9A-Za-z]+(-[0-9A-Za-z]+)?)(,(\*|[0-9A-Za-z]+(-[0-9A-Za-z]+)?))*$/;

export function cronError(cron: string): string | null {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return "Enter five fields: minute, hour, day of month, month and day of week. For example 0 2 * * * for every day at 02:00.";
  if (parts.some((p) => !CRON_FIELD.test(p))) return "Each field can use numbers, names (JAN-DEC, SUN-SAT), *, - and ,.";
  return null;
}

export function muteRuleFormError(f: MuteRuleForm): string | null {
  if (!f.name.trim()) return "Enter a name.";
  if (f.name.length > 255) return "The name can have up to 255 characters.";
  if (f.description.length > 1024) return "The description can have up to 1024 characters.";
  if (f.type === "recurring") {
    const c = cronError(f.cron);
    if (c) return c;
  } else if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(f.at)) return "Choose the date and time the mute starts.";
  const minutes = f.durationValue * (f.durationUnit === "days" ? 1440 : f.durationUnit === "hours" ? 60 : 1);
  if (!Number.isInteger(f.durationValue) || minutes < 1 || minutes > 15 * 1440) return "The duration must be between 1 minute and 15 days.";
  if (f.startDate && f.expireDate && f.expireDate <= f.startDate) return "The end date must be after the start date.";
  if (!f.alarms.length) return "Choose the alarms to mute.";
  if (f.alarms.length > 100) return "A mute rule can target up to 100 alarms.";
  return tagsError(f.tags);
}

export const muteSchedule = (f: MuteRuleForm) => (f.type === "recurring" ? `cron(${f.cron.trim()})` : `at(${f.at})`);

// ---------- Metric streams ----------

export const OUTPUT_FORMATS = [
  { value: "json", label: "JSON" },
  { value: "opentelemetry1.0", label: "OpenTelemetry 1.0.0" },
  { value: "opentelemetry0.7", label: "OpenTelemetry 0.7.0" },
];

export interface MetricStreamForm {
  name: string;
  firehoseArn: string;
  roleArn: string;
  outputFormat: string;
  scope: "all" | "include" | "exclude";
  /** Namespaces (whole namespace) or namespace + metric names. */
  filters: { namespace: string; metrics: string[] }[];
  statistics: { namespace: string; metricName: string; stats: string[] }[];
  includeLinkedAccounts: boolean;
  tags: TagPair[];
}

export function streamNameError(name: string): string | null {
  if (!name) return "Enter a name.";
  if (name.length > 255) return "The name can have up to 255 characters.";
  if (!/^[0-9A-Za-z_-]+$/.test(name)) return "The name can contain only letters, numbers, hyphens and underscores.";
  return null;
}

export function metricStreamFormError(f: MetricStreamForm): string | null {
  if (!/^arn:aws:firehose:[a-z0-9-]+:\d{12}:deliverystream\/.+$/.test(f.firehoseArn)) return "Choose a Firehose stream.";
  if (!/^arn:aws:iam::\d{12}:role\/.+$/.test(f.roleArn)) return "Choose the service role CloudWatch uses to write to Firehose.";
  if (f.scope !== "all" && !f.filters.length) return `Choose the namespaces to ${f.scope}.`;
  if (f.filters.some((x) => !x.namespace)) return "Choose a namespace for every filter.";
  if (f.statistics.length > 100) return "Up to 100 metrics can have additional statistics.";
  for (const s of f.statistics) {
    if (!s.namespace || !s.metricName) return "Choose the namespace and metric for every additional statistic.";
    if (!s.stats.length) return `Choose statistics for ${s.metricName}.`;
    if (s.stats.length > 20) return "A metric can have up to 20 additional statistics.";
    const bad = s.stats.find((x) => !isExtendedStatistic(x));
    if (bad) return `"${bad}" isn't an additional statistic. Use percentiles such as p90 or p99.`;
  }
  return streamNameError(f.name) ?? tagsError(f.tags);
}

// ---------- Log widgets ----------

/** A log widget's query: `SOURCE '/group' | SOURCE '/other' | fields ...` → its groups and the query. */
export function parseLogWidgetQuery(q: string): { groups: string[]; query: string } {
  const groups: string[] = [];
  let rest = q.trim();
  for (;;) {
    const m = /^SOURCE\s+'((?:[^'\\]|\\.)*)'\s*(\|\s*)?/i.exec(rest);
    if (!m) break;
    groups.push(m[1].replace(/\\'/g, "'"));
    rest = rest.slice(m[0].length);
  }
  return { groups, query: rest.trim() };
}

export const buildLogWidgetQuery = (groups: string[], query: string) => [...groups.map((g) => `SOURCE '${g.replace(/'/g, "\\'")}'`), query.trim()].filter(Boolean).join(" | ");

// ---------- Markdown (text widgets) ----------

export type MdInline = { kind: "text" | "bold" | "italic" | "code"; text: string } | { kind: "link"; text: string; href: string };
export type MdBlock = { kind: "heading"; level: number; inline: MdInline[] } | { kind: "paragraph"; inline: MdInline[] } | { kind: "list"; ordered: boolean; items: MdInline[][] } | { kind: "code"; text: string } | { kind: "rule" };

/** Inline markdown: **bold**, *italic*, `code` and [links](https://...). Only http(s), mailto and relative links. */
export function parseInline(s: string): MdInline[] {
  const out: MdInline[] = [];
  const re = /(\*\*([^*]+)\*\*|__([^_]+)__|\*([^*]+)\*|_([^_]+)_|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\))/g;
  let last = 0;
  for (const m of s.matchAll(re)) {
    if (m.index! > last) out.push({ kind: "text", text: s.slice(last, m.index) });
    if (m[2] ?? m[3]) out.push({ kind: "bold", text: m[2] ?? m[3] });
    else if (m[4] ?? m[5]) out.push({ kind: "italic", text: m[4] ?? m[5] });
    else if (m[6]) out.push({ kind: "code", text: m[6] });
    else {
      const href = m[8];
      if (/^(https?:|mailto:|\/|#)/i.test(href)) out.push({ kind: "link", text: m[7], href });
      else out.push({ kind: "text", text: m[7] });
    }
    last = m.index! + m[0].length;
  }
  if (last < s.length) out.push({ kind: "text", text: s.slice(last) });
  return out;
}

export function parseMarkdown(md: string): MdBlock[] {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const blocks: MdBlock[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: "paragraph", inline: parseInline(para.join(" ")) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^```/.test(line)) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !/^```/.test(lines[i])) code.push(lines[i]);
      blocks.push({ kind: "code", text: code.join("\n") });
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      blocks.push({ kind: "heading", level: h[1].length, inline: parseInline(h[2]) });
      continue;
    }
    if (/^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/.test(line)) {
      flush();
      blocks.push({ kind: "rule" });
      continue;
    }
    const li = /^\s*([-*+]|\d+\.)\s+(.*)$/.exec(line);
    if (li) {
      flush();
      const ordered = /\d/.test(li[1]);
      const prev = blocks.at(-1);
      if (prev?.kind === "list" && prev.ordered === ordered) prev.items.push(parseInline(li[2]));
      else blocks.push({ kind: "list", ordered, items: [parseInline(li[2])] });
      continue;
    }
    if (!line.trim()) flush();
    else para.push(line.trim());
  }
  flush();
  return blocks;
}
