"use client";

import { useState } from "react";
import useSWR from "swr";
import AreaChart from "@cloudscape-design/components/area-chart";
import BarChart from "@cloudscape-design/components/bar-chart";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import DateRangePicker, { type DateRangePickerProps } from "@cloudscape-design/components/date-range-picker";
import MixedLineBarChart, { type MixedLineBarChartProps } from "@cloudscape-design/components/mixed-line-bar-chart";
import PieChart from "@cloudscape-design/components/pie-chart";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { invalidate, useInstance } from "@/components/InstanceProvider";
import { api } from "@/lib/api";
import { autoPeriod, isAnomalyBand, RELATIVE_RANGES, resolveRange, STATE_LABELS, type Graph, type GraphRow, type TimeRange } from "@/lib/cloudwatch";

// ---------- Navigation ----------

type Section = "dashboards" | "alarms" | "in-alarm" | "mute-rules" | "metrics" | "streams" | "contributor-insights";
const SECTIONS: Record<Section, { text: string; href: string }> = {
  dashboards: { text: "Dashboards", href: "/cloudwatch/dashboards" },
  alarms: { text: "All alarms", href: "/cloudwatch/alarms" },
  "in-alarm": { text: "In alarm", href: "/cloudwatch/alarms?state=ALARM" },
  "mute-rules": { text: "Mute rules", href: "/cloudwatch/alarms/mute-rules" },
  metrics: { text: "All metrics", href: "/cloudwatch/metrics" },
  streams: { text: "Streams", href: "/cloudwatch/metrics/streams" },
  "contributor-insights": { text: "Contributor Insights", href: "/logs/contributor-insights" },
};

export function cwCrumbs(section?: Section, ...pages: { text: string; href: string }[]) {
  return [{ text: "CloudWatch", href: "/cloudwatch" }, ...(section ? [SECTIONS[section]] : []), ...pages];
}

export const alarmHref = (name: string, tab?: string) => `/cloudwatch/alarms/alarm?${new URLSearchParams({ name, ...(tab ? { tab } : {}) })}`;
/** The edit (or copy) page for an alarm's type. */
export const editHref = (a: { name: string; type: string }, copy = false) =>
  `/cloudwatch/alarms/${a.type === "CompositeAlarm" ? "create-composite" : a.type === "LogAlarm" ? "create-log" : "create"}?${new URLSearchParams({ [copy ? "copy" : "edit"]: a.name })}`;
export const dashboardHref = (name: string) => `/cloudwatch/dashboards/dashboard?${new URLSearchParams({ name })}`;
export const streamHref = (name: string) => `/cloudwatch/metrics/streams/stream?${new URLSearchParams({ name })}`;

/** Base64url JSON, for putting a graph in a link ("Share"). */
export function encodeState(v: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(v));
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function decodeState<T>(s: string | null): T | null {
  if (!s) return null;
  try {
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))) as T;
  } catch {
    return null;
  }
}

export const metricsHref = (graph: Graph, range?: TimeRange) => `/cloudwatch/metrics?graph=${encodeState({ graph, range })}`;

export async function refreshAlarms() {
  await Promise.all(["/api/cloudwatch/alarms", "/api/cloudwatch/alarm", "/api/cloudwatch/overview", "/api/cloudwatch/mute-rules"].map(invalidate));
}

// ---------- Alarm state ----------

export function AlarmStateIndicator({ state }: { state: string }) {
  const type = state === "ALARM" ? "error" : state === "OK" ? "success" : "pending";
  return <StatusIndicator type={type}>{STATE_LABELS[state] ?? state}</StatusIndicator>;
}

// ---------- Time range ----------

export type TimeZone = "utc" | "local";

export function formatTime(iso: string | Date, tz: TimeZone, withDate = true): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const opts: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hour12: false, ...(withDate ? { year: "numeric", month: "2-digit", day: "2-digit" } : {}), ...(tz === "utc" ? { timeZone: "UTC" } : {}) };
  return d.toLocaleString("sv-SE", opts).replace(",", "") + (tz === "utc" && withDate ? " UTC" : "");
}

const AUTO_REFRESH = [
  { id: "0", text: "Off" },
  { id: "10", text: "10 seconds" },
  { id: "60", text: "1 Minute" },
  { id: "120", text: "2 Minutes" },
  { id: "300", text: "5 Minutes" },
  { id: "900", text: "15 Minutes" },
];

/** The console's graph controls: 1h 3h 12h 1d 3d 1w Custom, the time zone, refresh and auto refresh. */
export function RangeControls(props: { range: TimeRange; onRange: (r: TimeRange) => void; tz: TimeZone; onTz: (tz: TimeZone) => void; onRefresh?: () => void; autoRefresh?: number; onAutoRefresh?: (s: number) => void }) {
  const r0 = props.range;
  const preset = r0.type === "relative" ? RELATIVE_RANGES.find((r) => r.minutes === r0.minutes) : undefined;
  const [custom, setCustom] = useState(!preset);
  const value: DateRangePickerProps.Value =
    props.range.type === "absolute" ? { type: "absolute", startDate: props.range.start, endDate: props.range.end } : { type: "relative", amount: props.range.minutes, unit: "minute" };
  return (
    <SpaceBetween direction="horizontal" size="xs" alignItems="center">
      <SegmentedControl
        label="Time range"
        selectedId={custom ? null : (preset?.key ?? null)}
        options={RELATIVE_RANGES.map((r) => ({ id: r.key, text: r.key }))}
        onChange={({ detail }) => {
          setCustom(false);
          props.onRange({ type: "relative", minutes: RELATIVE_RANGES.find((r) => r.key === detail.selectedId)!.minutes });
        }}
      />
      <Button variant={custom ? "primary" : "normal"} onClick={() => setCustom(!custom)}>
        Custom
      </Button>
      {custom && (
        <DateRangePicker
          value={value}
          onChange={({ detail }) => {
            const v = detail.value;
            if (!v) return;
            if (v.type === "absolute") props.onRange({ type: "absolute", start: v.startDate, end: v.endDate });
            else {
              const unit: Record<string, number> = { second: 1 / 60, minute: 1, hour: 60, day: 1440, week: 10080, month: 43200, year: 525600 };
              props.onRange({ type: "relative", minutes: Math.max(1, Math.round(v.amount * (unit[v.unit] ?? 1))) });
            }
          }}
          relativeOptions={[]}
          isValidRange={(r) => (r?.type === "absolute" && (!r.startDate || !r.endDate || Date.parse(r.startDate) >= Date.parse(r.endDate)) ? { valid: false, errorMessage: "Choose a start before the end." } : { valid: true })}
          placeholder="Choose a time range"
          i18nStrings={{
            relativeModeTitle: "Relative",
            absoluteModeTitle: "Absolute",
            relativeRangeSelectionHeading: "Choose a range",
            cancelButtonLabel: "Cancel",
            applyButtonLabel: "Apply",
            clearButtonLabel: "Clear",
            customRelativeRangeOptionLabel: "Custom range",
            customRelativeRangeOptionDescription: "Set a custom range in the past",
            customRelativeRangeUnitLabel: "Unit of time",
            customRelativeRangeDurationLabel: "Duration",
            formatRelativeRange: (r) => `Last ${r.amount} ${r.unit}${r.amount === 1 ? "" : "s"}`,
            formatUnit: (unit, n) => (n === 1 ? unit : `${unit}s`),
            startDateLabel: "Start date",
            endDateLabel: "End date",
            startTimeLabel: "Start time",
            endTimeLabel: "End time",
          }}
          timeOffset={props.tz === "utc" ? 0 : undefined}
          expandToViewport
        />
      )}
      <Select
        selectedOption={{ value: props.tz, label: props.tz === "utc" ? "UTC timezone" : "Local timezone" }}
        options={[
          { value: "utc", label: "UTC timezone" },
          { value: "local", label: "Local timezone" },
        ]}
        onChange={({ detail }) => props.onTz(detail.selectedOption.value as TimeZone)}
        ariaLabel="Time zone"
      />
      {props.onRefresh && <Button iconName="refresh" ariaLabel="Refresh" onClick={props.onRefresh} />}
      {props.onAutoRefresh && (
        <ButtonDropdown
          items={AUTO_REFRESH.map((a) => ({ ...a, iconName: String(props.autoRefresh ?? 0) === a.id ? ("check" as const) : undefined }))}
          onItemClick={({ detail }) => props.onAutoRefresh!(Number(detail.id))}
          ariaLabel="Auto refresh"
        >
          {props.autoRefresh ? `Auto refresh: ${AUTO_REFRESH.find((a) => a.id === String(props.autoRefresh))?.text}` : "Auto refresh"}
        </ButtonDropdown>
      )}
    </SpaceBetween>
  );
}

// ---------- Metric data ----------

export interface Series {
  rowId: string;
  label: string;
  points: { x: string; y: number }[];
  band?: "upper" | "lower";
  status?: string;
}

/**
 * GetMetricData for a graph's rows over a time range. A relative range is resolved when fetched,
 * so refreshing (or auto refresh) moves the window forward.
 */
export function useMetricData(rows: GraphRow[], range: TimeRange, opts: { period?: number; refreshInterval?: number } = {}) {
  const { port, region } = useInstance();
  const period = opts.period ?? autoPeriod(range);
  const body = JSON.stringify({ rows, range, period });
  return useSWR<{ series: Series[]; messages: string[] }>(
    rows.length && port ? ["/api/cloudwatch/metric-data", body, port, region] : null,
    () => {
      const { start, end } = resolveRange(range);
      return api("/api/cloudwatch/metric-data", { method: "POST", body: JSON.stringify({ rows, range: { start: start.toISOString(), end: end.toISOString() }, period }) });
    },
    { refreshInterval: opts.refreshInterval ? opts.refreshInterval * 1000 : 0, keepPreviousData: true },
  );
}

// ---------- Graph ----------

const compact = (y: number) => {
  const a = Math.abs(y);
  if (a >= 1e9) return `${(y / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${(y / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${(y / 1e3).toFixed(1)}k`;
  return String(Math.round(y * 100) / 100);
};

/** The label a series shows in the legend: the row's label, else what CloudWatch returned. */
function seriesTitle(s: Series, rows: GraphRow[]): string {
  const row = rows.find((r) => r.id === s.rowId);
  let base = row?.label || s.label || s.rowId;
  // Metrics with the same name (different dimensions) get their dimension values, like "Requests home".
  if (row?.kind === "metric" && !row.label && row.dimensions.length && (!s.label || s.label === row.metricName)) {
    const same = rows.filter((r) => r.kind === "metric" && !r.label && r.metricName === row.metricName);
    if (same.length > 1) base = `${row.metricName} ${row.dimensions.map((d) => d.value).join(" ")}`;
  }
  return s.band ? `${base} (${s.band === "upper" ? "upper band" : "lower band"})` : base;
}

const lastValue = (s: Series) => s.points.at(-1)?.y;

/** Draws a graph's data in its view: line, stacked area, number, gauge, bar or pie. */
export function GraphView({ graph, series, range, tz, height = 260, loading, error, thresholds = [] }: {
  graph: Graph;
  series?: Series[];
  range: TimeRange;
  tz: TimeZone;
  height?: number;
  loading?: boolean;
  error?: string;
  /** Extra horizontal lines (an alarm's threshold). */
  thresholds?: { title: string; y: number }[];
}) {
  const rows = graph.rows;
  const visible = (series ?? []).filter((s) => {
    const r = rows.find((x) => x.id === s.rowId);
    return r ? r.visible || (r.kind === "expression" && isAnomalyBand(r.expression)) : true;
  });
  const { start, end } = resolveRange(range);
  const hours = (end.getTime() - start.getTime()) / 3_600_000;
  const tick = (d: Date) => formatTime(d, tz, hours > 24);
  const empty = <Box textAlign="center" color="inherit">{rows.length ? "No data available." : "Your CloudWatch graph is empty. Select some metrics to appear here."}</Box>;
  const status = error ? "error" : loading && !series ? "loading" : "finished";
  const annotations = [
    ...graph.annotations.filter((a) => a.visible).flatMap((a) => (a.fill === "between" ? [{ title: a.label || "Lower", y: a.value }, { title: a.label || "Upper", y: a.value2 ?? a.value }] : [{ title: a.label || `${a.value}`, y: a.value }])),
    ...thresholds,
  ];
  const yDomain = graph.yAxis.left.min !== undefined || graph.yAxis.left.max !== undefined ? ([graph.yAxis.left.min ?? 0, graph.yAxis.left.max ?? Math.max(1, ...visible.flatMap((s) => s.points.map((p) => p.y)))] as [number, number]) : undefined;
  const common = { height, statusType: status as "loading" | "finished" | "error", errorText: error, loadingText: "Loading data", empty, noMatch: empty, hideFilter: true, legendTitle: undefined, hideLegend: graph.legend === "hidden", ariaLabel: graph.title || "Graph" };

  if (graph.view === "singleValue") {
    return visible.length ? (
      <ColumnLayout columns={Math.min(4, visible.length)} variant="text-grid">
        {visible.filter((s) => !s.band).map((s) => (
          <div key={`${s.rowId}-${s.label}`}>
            <Box variant="awsui-key-label">{seriesTitle(s, rows)}</Box>
            <Box fontSize="display-l" fontWeight="light">
              {lastValue(s) === undefined ? "-" : compact(lastValue(s)!)}
            </Box>
          </div>
        ))}
      </ColumnLayout>
    ) : (
      <Box padding="l">{loading ? <StatusIndicator type="loading">Loading data</StatusIndicator> : empty}</Box>
    );
  }
  if (graph.view === "gauge") {
    const min = graph.yAxis.left.min ?? 0;
    const max = graph.yAxis.left.max ?? 100;
    return (
      <ColumnLayout columns={Math.min(4, Math.max(1, visible.length))}>
        {visible.filter((s) => !s.band).map((s) => (
          <Gauge key={`${s.rowId}-${s.label}`} title={seriesTitle(s, rows)} value={lastValue(s)} min={min} max={max} />
        ))}
        {!visible.length && <Box padding="l">{loading ? <StatusIndicator type="loading">Loading data</StatusIndicator> : empty}</Box>}
      </ColumnLayout>
    );
  }
  if (graph.view === "bar") {
    const data = visible.filter((s) => !s.band && lastValue(s) !== undefined).map((s) => ({ x: seriesTitle(s, rows), y: lastValue(s)! }));
    return <BarChart {...common} series={data.length ? [{ type: "bar", title: "Latest value", data }] : []} xScaleType="categorical" i18nStrings={{ yTickFormatter: compact }} hideLegend yDomain={yDomain} />;
  }
  if (graph.view === "pie") {
    const data = visible.filter((s) => !s.band && lastValue(s) !== undefined).map((s) => ({ title: seriesTitle(s, rows), value: Math.max(0, lastValue(s)!) }));
    return <PieChart {...common} data={data} variant="donut" hideDescriptions size={height < 300 ? "small" : height < 440 ? "medium" : "large"} />;
  }
  const xDomain = [start, end] as [Date, Date];
  if (graph.view === "stacked") {
    return (
      <AreaChart
        {...common}
        series={[
          ...visible.filter((s) => !s.band).map((s) => ({ type: "area" as const, title: seriesTitle(s, rows), data: s.points.map((p) => ({ x: new Date(p.x), y: p.y })) })),
          ...annotations.map((a) => ({ type: "threshold" as const, title: a.title, y: a.y })),
        ]}
        xScaleType="time"
        xDomain={xDomain}
        yDomain={yDomain}
        i18nStrings={{ xTickFormatter: tick, yTickFormatter: compact }}
      />
    );
  }
  const chartSeries: MixedLineBarChartProps<Date>["series"] = [
    ...visible.map((s) => ({ type: "line" as const, title: seriesTitle(s, rows), data: s.points.map((p) => ({ x: new Date(p.x), y: p.y })), ...(s.band ? { color: "#8d99a8" } : {}) })),
    ...annotations.map((a) => ({ type: "threshold" as const, title: a.title, y: a.y, color: "#d91515" })),
  ];
  return <MixedLineBarChart {...common} series={chartSeries} xScaleType="time" xDomain={xDomain} yDomain={yDomain} yTitle={graph.yAxis.left.label} i18nStrings={{ xTickFormatter: tick, yTickFormatter: compact }} />;
}

/** A semicircle gauge between min and max. */
function Gauge({ title, value, min, max }: { title: string; value?: number; min: number; max: number }) {
  const ratio = value === undefined ? 0 : Math.min(1, Math.max(0, (value - min) / (max - min || 1)));
  const angle = Math.PI * (1 - ratio);
  const x = 60 + 50 * Math.cos(angle);
  const y = 60 - 50 * Math.sin(angle);
  return (
    <Box textAlign="center">
      <svg viewBox="0 0 120 70" width="100%" style={{ maxWidth: 220 }} role="img" aria-label={`${title}: ${value ?? "no data"}`}>
        <path d="M10 60 A50 50 0 0 1 110 60" fill="none" stroke="#8d99a8" strokeOpacity="0.35" strokeWidth="10" />
        {value !== undefined && <path d={`M10 60 A50 50 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}`} fill="none" stroke="#0972d3" strokeWidth="10" />}
        <text x="60" y="58" textAnchor="middle" fontSize="16" fill="currentColor">
          {value === undefined ? "-" : compact(value)}
        </text>
        <text x="10" y="69" textAnchor="middle" fontSize="7" fill="currentColor">
          {min}
        </text>
        <text x="110" y="69" textAnchor="middle" fontSize="7" fill="currentColor">
          {max}
        </text>
      </svg>
      <Box variant="small">{title}</Box>
    </Box>
  );
}
