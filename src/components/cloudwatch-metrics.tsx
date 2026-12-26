"use client";

import { useMemo, useState } from "react";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import BreadcrumbGroup from "@cloudscape-design/components/breadcrumb-group";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Link from "@cloudscape-design/components/link";
import Modal from "@cloudscape-design/components/modal";
import Multiselect from "@cloudscape-design/components/multiselect";
import Pagination from "@cloudscape-design/components/pagination";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import Textarea from "@cloudscape-design/components/textarea";
import TextFilter from "@cloudscape-design/components/text-filter";
import Tiles from "@cloudscape-design/components/tiles";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { invalidate } from "@/components/InstanceProvider";
import { api } from "@/lib/api";
import {
  dimensionSetName,
  graphError,
  graphProperties,
  isAnomalyBand,
  isInsightsQuery,
  metricKey,
  metricLabel,
  nextId,
  parseBand,
  PERIODS,
  periodLabel,
  rowsFromWidgetMetrics,
  STATISTICS,
  VIEWS,
  type Graph,
  type GraphRow,
  type HorizontalAnnotation,
  type MetricId,
  type View,
} from "@/lib/cloudwatch";
import type { Series } from "@/components/cloudwatch";

type MetricRow = Extract<GraphRow, { kind: "metric" }>;

export function useMetricsList() {
  return useApi<{ metrics: MetricId[] }>("/api/cloudwatch/metrics");
}

export function newMetricRow(m: MetricId, rows: GraphRow[], defaults: { stat?: string; period?: number } = {}): MetricRow {
  return { kind: "metric", id: nextId(rows, "m"), ...m, stat: defaults.stat ?? "Average", period: defaults.period ?? 300, label: "", visible: true, yAxis: "left" };
}

// ---------- Browse ----------

/**
 * Browse: namespaces → dimension sets → metrics, with a search box. Checking a metric graphs it.
 * `single` makes the metric table single-select (the alarm wizard picks one metric at a time).
 */
export function MetricBrowser({ rows, onToggle, single = false }: { rows: GraphRow[]; onToggle: (m: MetricId, on: boolean) => void; single?: boolean }) {
  const { data, isLoading, mutate } = useMetricsList();
  const [namespace, setNamespace] = useState<string | null>(null);
  const [dimSet, setDimSet] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const metrics = useMemo(() => data?.metrics ?? [], [data]);
  const graphed = new Set(rows.filter((r): r is MetricRow => r.kind === "metric").map(metricKey));
  const namespaces = useMemo(() => {
    const m = new Map<string, number>();
    metrics.forEach((x) => m.set(x.namespace, (m.get(x.namespace) ?? 0) + 1));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [metrics]);
  const inNs = metrics.filter((m) => m.namespace === namespace);
  const sets = useMemo(() => {
    const m = new Map<string, { names: string[]; count: number }>();
    inNs.forEach((x) => {
      const names = x.dimensions.map((d) => d.name).sort();
      const k = dimensionSetName(names);
      m.set(k, { names, count: (m.get(k)?.count ?? 0) + 1 });
    });
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [inNs]);
  const q = search.trim().toLowerCase();
  const matches = (m: MetricId) => !q || [m.namespace, m.metricName, ...m.dimensions.flatMap((d) => [d.name, d.value])].some((v) => v.toLowerCase().includes(q));
  const listed = (q && !dimSet ? metrics.filter((m) => (!namespace || m.namespace === namespace) && matches(m)) : inNs.filter((m) => dimensionSetName(m.dimensions.map((d) => d.name)) === dimSet && matches(m))).sort(
    (a, b) => a.metricName.localeCompare(b.metricName) || metricLabel(a).localeCompare(metricLabel(b)),
  );
  const pageSize = 50;
  const shown = listed.slice((page - 1) * pageSize, page * pageSize);
  const dimNames = [...new Set(listed.flatMap((m) => m.dimensions.map((d) => d.name)))].sort();
  const custom = namespaces.filter(([n]) => !n.startsWith("AWS/"));
  const aws = namespaces.filter(([n]) => n.startsWith("AWS/"));
  const crumbs = [{ text: "All", href: "#all" }, ...(namespace ? [{ text: namespace, href: "#ns" }] : []), ...(dimSet ? [{ text: dimSet, href: "#set" }] : [])];
  const nsCard = ([n, count]: [string, number]) => (
    <Box key={n} padding={{ vertical: "xs" }}>
      <Link
        onFollow={(e) => {
          e.preventDefault();
          setNamespace(n);
          setDimSet(null);
          setPage(1);
        }}
        href="#"
      >
        {n}
      </Link>
      <Box variant="small" color="text-body-secondary">
        {count} metric{count === 1 ? "" : "s"}
      </Box>
    </Box>
  );
  return (
    <SpaceBetween size="m">
      <SpaceBetween direction="horizontal" size="xs" alignItems="center">
        <BreadcrumbGroup
          items={crumbs}
          ariaLabel="Browse location"
          onFollow={(e) => {
            e.preventDefault();
            if (e.detail.href === "#all") {
              setNamespace(null);
              setDimSet(null);
            } else if (e.detail.href === "#ns") setDimSet(null);
            setPage(1);
          }}
        />
        <Button iconName="refresh" variant="icon" ariaLabel="Refresh metrics" onClick={() => mutate()} />
      </SpaceBetween>
      <TextFilter
        filteringText={search}
        filteringPlaceholder="Search for any metric, dimension, resource id or account id"
        filteringAriaLabel="Search metrics"
        onChange={({ detail }) => {
          setSearch(detail.filteringText);
          setDimSet(null);
          setPage(1);
        }}
      />
      {isLoading && <Box>Loading metrics...</Box>}
      {!q && !namespace && data && (
        <ColumnLayout columns={2}>
          <div>
            <Box variant="h4">Custom namespaces ({custom.length})</Box>
            {custom.length ? custom.map(nsCard) : <Box color="text-body-secondary">No custom namespaces. Publish data with PutMetricData to create one.</Box>}
          </div>
          <div>
            <Box variant="h4">AWS namespaces ({aws.length})</Box>
            {aws.length ? aws.map(nsCard) : <Box color="text-body-secondary">No AWS metrics with data in the last two weeks.</Box>}
          </div>
        </ColumnLayout>
      )}
      {!q && namespace && !dimSet && (
        <SpaceBetween size="xxs">
          <Box variant="h4">{namespace}: dimension sets</Box>
          {sets.map(([k, v]) => (
            <Box key={k} padding={{ vertical: "xxs" }}>
              <Link
                href="#"
                onFollow={(e) => {
                  e.preventDefault();
                  setDimSet(k);
                  setPage(1);
                }}
              >
                {k}
              </Link>{" "}
              <Box variant="span" color="text-body-secondary" fontSize="body-s">
                {v.count} metric{v.count === 1 ? "" : "s"}
              </Box>
            </Box>
          ))}
        </SpaceBetween>
      )}
      {(q || dimSet) && (
        <Table
          variant="embedded"
          items={shown}
          trackBy={(m) => metricKey(m)}
          selectionType={single ? "single" : "multi"}
          selectedItems={shown.filter((m) => graphed.has(metricKey(m)))}
          onSelectionChange={({ detail }) => {
            const now = new Set(detail.selectedItems.map(metricKey));
            for (const m of shown) {
              const was = graphed.has(metricKey(m));
              const is = now.has(metricKey(m));
              if (was !== is) onToggle(m, is);
            }
          }}
          ariaLabels={{ itemSelectionLabel: (_, m) => metricLabel(m), allItemsSelectionLabel: () => "Select all metrics", selectionGroupLabel: "Metrics" }}
          header={<Header counter={`(${listed.length})`}>{dimSet ? `${namespace} › ${dimSet}` : "Search results"}</Header>}
          columnDefinitions={[
            ...(dimSet ? [] : [{ id: "ns", header: "Namespace", cell: (m: MetricId) => m.namespace }]),
            ...dimNames.map((n) => ({ id: `d:${n}`, header: n, cell: (m: MetricId) => m.dimensions.find((d) => d.name === n)?.value ?? "-" })),
            { id: "metric", header: "Metric name", cell: (m: MetricId) => m.metricName },
          ]}
          pagination={<Pagination currentPageIndex={page} pagesCount={Math.max(1, Math.ceil(listed.length / pageSize))} onChange={({ detail }) => setPage(detail.currentPageIndex)} />}
          empty={<Box textAlign="center" color="inherit">No metrics match.</Box>}
        />
      )}
    </SpaceBetween>
  );
}

// ---------- Graphed metrics ----------

const MATH_TEMPLATES = [
  { id: "empty", text: "Start with empty expression", expression: "" },
  { id: "sum", text: "Sum of all metrics: SUM(METRICS())", expression: "SUM(METRICS())" },
  { id: "avg", text: "Average of all metrics: AVG(METRICS())", expression: "AVG(METRICS())" },
  { id: "rate", text: "Rate of change: RATE(m1)", expression: "RATE(m1)" },
  { id: "diff", text: "Difference from previous: DIFF(m1)", expression: "DIFF(m1)" },
  { id: "fill", text: "Fill gaps with 0: FILL(m1, 0)", expression: "FILL(m1, 0)" },
  { id: "pct", text: "Percentage: 100 * m1 / m2", expression: "100 * m1 / m2" },
  { id: "if", text: "Condition: IF(m1 > 10, 1, 0)", expression: "IF(m1 > 10, 1, 0)" },
  { id: "running", text: "Running total: RUNNING_SUM(m1)", expression: "RUNNING_SUM(m1)" },
  { id: "search", text: "Search: SEARCH('{Namespace} MetricName', 'Average')", expression: "SEARCH('{Namespace} MetricName', 'Average', 300)" },
];

export function GraphedMetrics({ rows, onChange, series, onQuery, single }: { rows: GraphRow[]; onChange: (rows: GraphRow[]) => void; series?: Series[]; onQuery?: (row: GraphRow) => void; single?: { returnId: string; onReturnId: (id: string) => void } }) {
  const [model, setModel] = useState<MetricRow | null>(null);
  const set = (i: number, patch: Partial<GraphRow>) => onChange(rows.map((r, j) => (j === i ? ({ ...r, ...patch } as GraphRow) : r)));
  const errors = (id: string) => series?.filter((s) => s.rowId === id && s.status && s.status !== "Complete").map((s) => s.status) ?? [];
  const problem = graphError({ title: "", view: "timeSeries", rows, annotations: [], yAxis: { left: {}, right: {} }, legend: "bottom" });
  const addBand = (r: MetricRow) => {
    const id = nextId(rows, "ad");
    onChange([...rows, { kind: "expression", id, expression: `ANOMALY_DETECTION_BAND(${r.id}, 2)`, label: `${r.label || r.metricName} (expected)`, visible: true, yAxis: r.yAxis }]);
  };
  return (
    <SpaceBetween size="s">
      <Table
        variant="embedded"
        items={rows}
        trackBy="id"
        header={
          <Header
            counter={`(${rows.length})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <ButtonDropdown
                  items={MATH_TEMPLATES.map((t) => ({ id: t.id, text: t.text }))}
                  onItemClick={({ detail }) => {
                    const t = MATH_TEMPLATES.find((x) => x.id === detail.id)!;
                    onChange([...rows, { kind: "expression", id: nextId(rows, "e"), expression: t.expression, label: "", visible: true, yAxis: "left" }]);
                  }}
                >
                  Add math
                </ButtonDropdown>
                {onQuery && (
                  <Button onClick={() => onQuery({ kind: "expression", id: nextId(rows, "q"), expression: "", label: "", visible: true, yAxis: "left" })}>Add query</Button>
                )}
              </SpaceBetween>
            }
          >
            Graphed metrics
          </Header>
        }
        columnDefinitions={[
          {
            id: "show",
            header: single ? "Alarm on" : "",
            width: 70,
            cell: (r) =>
              single ? (
                <input type="radio" name="alarm-row" aria-label={`Alarm on ${r.id}`} checked={single.returnId === r.id} disabled={r.kind === "expression" && isAnomalyBand(r.expression)} onChange={() => single.onReturnId(r.id)} />
              ) : (
                <Checkbox checked={r.visible} ariaLabel={`Show ${r.id}`} onChange={({ detail }) => set(rows.indexOf(r), { visible: detail.checked })} />
              ),
          },
          {
            id: "id",
            header: "Id",
            width: 120,
            cell: (r) => <Input value={r.id} ariaLabel="Id" onChange={({ detail }) => renameId(rows, onChange, r.id, detail.value)} invalid={!/^[a-z][a-zA-Z0-9_]*$/.test(r.id)} />,
          },
          { id: "label", header: "Label", minWidth: 140, cell: (r) => <Input value={r.label} placeholder={r.kind === "metric" ? r.metricName : r.id} ariaLabel="Label" onChange={({ detail }) => set(rows.indexOf(r), { label: detail.value })} /> },
          {
            id: "details",
            header: "Details",
            minWidth: 260,
            cell: (r) =>
              r.kind === "metric" ? (
                <Box>
                  {r.namespace} • {r.metricName}
                  {r.dimensions.map((d) => ` • ${d.name}: ${d.value}`).join("")}
                  {errors(r.id).length > 0 && <Box color="text-status-error" fontSize="body-s">{errors(r.id).join(", ")}</Box>}
                </Box>
              ) : (
                <SpaceBetween size="xxs">
                  <Input value={r.expression} placeholder={isInsightsQuery(r.expression) ? "SELECT ..." : "m1 + m2"} ariaLabel="Expression" onChange={({ detail }) => set(rows.indexOf(r), { expression: detail.value })} />
                  {isAnomalyBand(r.expression) && (() => {
                    const b = parseBand(r.expression);
                    const target = rows.find((x): x is MetricRow => x.kind === "metric" && x.id === b?.metricId);
                    return target ? (
                      <Link variant="secondary" fontSize="body-s" onFollow={() => setModel(target)}>
                        Edit anomaly detection model
                      </Link>
                    ) : null;
                  })()}
                  {isInsightsQuery(r.expression) && onQuery && (
                    <Link variant="secondary" fontSize="body-s" onFollow={() => onQuery(r)}>
                      Edit in query builder
                    </Link>
                  )}
                </SpaceBetween>
              ),
          },
          {
            id: "stat",
            header: "Statistic",
            width: 150,
            cell: (r) =>
              r.kind === "metric" ? (
                <Select
                  selectedOption={{ value: r.stat, label: r.stat }}
                  options={[...new Set([...STATISTICS, r.stat])].map((s) => ({ value: s, label: s }))}
                  filteringType="auto"
                  onChange={({ detail }) => set(rows.indexOf(r), { stat: detail.selectedOption.value! })}
                  ariaLabel="Statistic"
                  expandToViewport
                />
              ) : (
                "-"
              ),
          },
          {
            id: "period",
            header: "Period",
            width: 150,
            cell: (r) =>
              r.kind === "metric" ? (
                <Select
                  selectedOption={{ value: String(r.period), label: periodLabel(r.period) }}
                  options={PERIODS.map((p) => ({ value: String(p.value), label: p.label }))}
                  onChange={({ detail }) => set(rows.indexOf(r), { period: Number(detail.selectedOption.value) })}
                  ariaLabel="Period"
                  expandToViewport
                />
              ) : isInsightsQuery(r.expression) ? (
                <Select
                  selectedOption={{ value: String(r.period ?? 300), label: periodLabel(r.period ?? 300) }}
                  options={PERIODS.filter((p) => p.value >= 60).map((p) => ({ value: String(p.value), label: p.label }))}
                  onChange={({ detail }) => set(rows.indexOf(r), { period: Number(detail.selectedOption.value) })}
                  ariaLabel="Period"
                  expandToViewport
                />
              ) : (
                "-"
              ),
          },
          ...(single
            ? []
            : [
                {
                  id: "axis",
                  header: "Y axis",
                  width: 110,
                  cell: (r: GraphRow) => (
                    <Select
                      selectedOption={{ value: r.yAxis, label: r.yAxis === "left" ? "Left" : "Right" }}
                      options={[
                        { value: "left", label: "Left" },
                        { value: "right", label: "Right" },
                      ]}
                      onChange={({ detail }) => set(rows.indexOf(r), { yAxis: detail.selectedOption.value as "left" | "right" })}
                      ariaLabel="Y axis"
                      expandToViewport
                    />
                  ),
                },
              ]),
          {
            id: "actions",
            header: "Actions",
            width: 130,
            cell: (r) => (
              <SpaceBetween direction="horizontal" size="xxs">
                {r.kind === "metric" && !rows.some((x) => x.kind === "expression" && parseBand(x.expression)?.metricId === r.id) && (
                  <Button variant="icon" iconName="insert-row" ariaLabel={`Show anomaly detection band for ${r.id}`} onClick={() => addBand(r)} />
                )}
                <Button variant="icon" iconName="copy" ariaLabel={`Duplicate ${r.id}`} onClick={() => onChange([...rows, { ...r, id: nextId(rows, r.kind === "metric" ? "m" : "e") }])} />
                <Button variant="icon" iconName="close" ariaLabel={`Remove ${r.id}`} onClick={() => onChange(rows.filter((x) => x !== r))} />
              </SpaceBetween>
            ),
          },
        ]}
        empty={<Box textAlign="center" color="inherit">No metrics graphed. Choose metrics on the Browse tab, or add math or a query.</Box>}
      />
      {problem && rows.length > 0 && <Alert type="warning">{problem}</Alert>}
      <Box variant="small" color="text-body-secondary">
        The insert-row icon adds an anomaly detection band (ANOMALY_DETECTION_BAND) for a metric. The number in the expression is the band width: a higher number gives a wider band.
      </Box>
      {model && <AnomalyModelModal metric={model} onDismiss={() => setModel(null)} onDeleted={() => onChange(rows.filter((x) => !(x.kind === "expression" && parseBand(x.expression)?.metricId === model.id)))} />}
    </SpaceBetween>
  );
}

/** Renaming an id also renames it in expressions that use it. */
function renameId(rows: GraphRow[], onChange: (rows: GraphRow[]) => void, from: string, to: string) {
  const re = new RegExp(`\\b${from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g");
  onChange(rows.map((r) => (r.id === from ? { ...r, id: to } : r.kind === "expression" && from ? { ...r, expression: r.expression.replace(re, to) } : r)));
}

/** Edit model: exclude time periods from training, set the metric's time zone, or delete the model. */
function AnomalyModelModal({ metric, onDismiss, onDeleted }: { metric: MetricRow; onDismiss: () => void; onDeleted: () => void }) {
  const run = useAction();
  const { data } = useApi<{ models: { namespace: string; metricName: string; dimensions: { name: string; value: string }[]; stat: string; state: string; excluded: { start: string; end: string }[]; timezone?: string }[] }>("/api/cloudwatch/anomaly-models");
  const found = data?.models.find((m) => m.namespace === metric.namespace && m.metricName === metric.metricName && m.stat === metric.stat && metricKey({ ...m, namespace: m.namespace }) === metricKey(metric));
  const [excluded, setExcluded] = useState<{ start: string; end: string }[] | null>(null);
  const [tz, setTz] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const ranges = excluded ?? found?.excluded.map((x) => ({ start: x.start.slice(0, 16), end: x.end.slice(0, 16) })) ?? [];
  const zone = tz ?? found?.timezone ?? "";
  const model = { namespace: metric.namespace, metricName: metric.metricName, dimensions: metric.dimensions, stat: metric.stat };
  const save = async () => {
    setBusy(true);
    const r = await run(
      () => api("/api/cloudwatch/anomaly-models", { method: "PUT", body: JSON.stringify({ model: { ...model, excluded: ranges.filter((x) => x.start && x.end).map((x) => ({ start: new Date(x.start).toISOString(), end: new Date(x.end).toISOString() })), timezone: zone } }) }),
      `Updated the anomaly detection model for ${metric.metricName}.`,
      { inlineError: true },
    );
    setBusy(false);
    if (!r.ok) return setError(r.error);
    await invalidate("/api/cloudwatch/anomaly-models");
    onDismiss();
  };
  const remove = async () => {
    setBusy(true);
    const r = await run(() => api("/api/cloudwatch/anomaly-models", { method: "DELETE", body: JSON.stringify({ model }) }), `Deleted the anomaly detection model for ${metric.metricName}.`, { inlineError: true });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    await invalidate("/api/cloudwatch/anomaly-models");
    onDeleted();
    onDismiss();
  };
  return (
    <Modal
      visible
      size="large"
      header="Edit anomaly detection model"
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={remove} disabled={!found || busy}>
              Delete model
            </Button>
            <Button variant="link" onClick={onDismiss}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={save}>
              Update
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box>
          {metric.namespace} • {metric.metricName} • {metric.stat}
          {found ? ` • Model state: ${found.state}` : " • No model yet: CloudWatch creates one when the band is first graphed or alarmed on."}
        </Box>
        <FormField label="Exclude time periods from training" description="Periods with unusual events (deployments, outages) that the model shouldn't learn from.">
          <SpaceBetween size="xs">
            {ranges.map((x, i) => (
              <SpaceBetween key={i} direction="horizontal" size="xs" alignItems="center">
                <input type="datetime-local" aria-label="Start date" value={x.start} onChange={(e) => setExcluded(ranges.map((y, j) => (j === i ? { ...y, start: e.target.value } : y)))} />
                <input type="datetime-local" aria-label="End date" value={x.end} onChange={(e) => setExcluded(ranges.map((y, j) => (j === i ? { ...y, end: e.target.value } : y)))} />
                <Button onClick={() => setExcluded(ranges.filter((_, j) => j !== i))}>Remove</Button>
              </SpaceBetween>
            ))}
            <Button onClick={() => setExcluded([...ranges, { start: "", end: "" }])}>Add time period</Button>
          </SpaceBetween>
        </FormField>
        <FormField label="Metric timezone" description="The model uses this time zone to handle daylight saving time changes. For example America/New_York.">
          <Input value={zone} placeholder="UTC" onChange={({ detail }) => setTz(detail.value)} />
        </FormField>
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}

// ---------- Metrics Insights query ----------

const FUNCS = ["AVG", "SUM", "MIN", "MAX", "COUNT"];

interface Builder {
  namespace: string;
  metric: string;
  func: string;
  filters: { key: string; op: "=" | "!="; value: string }[];
  groupBy: string[];
  orderFunc: string;
  order: "" | "ASC" | "DESC";
  limit: string;
}

export function buildQuery(b: Builder): string {
  if (!b.namespace || !b.metric) return "";
  const where = b.filters.filter((f) => f.key && f.value).map((f) => `${quote(f.key)} ${f.op} '${f.value.replace(/'/g, "''")}'`);
  const schema = b.groupBy.length || b.filters.length ? `SCHEMA(${quote(b.namespace, true)}${[...new Set([...b.groupBy, ...b.filters.map((f) => f.key)])].filter(Boolean).map((k) => `, ${quote(k)}`).join("")})` : quote(b.namespace, true);
  return [
    `SELECT ${b.func}(${quote(b.metric)})`,
    `FROM ${schema}`,
    where.length ? `WHERE ${where.join(" AND ")}` : "",
    b.groupBy.length ? `GROUP BY ${b.groupBy.map((k) => quote(k)).join(", ")}` : "",
    b.order ? `ORDER BY ${b.orderFunc || b.func}() ${b.order}` : "",
    b.limit ? `LIMIT ${b.limit}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

const quote = (s: string, always = false) => (always || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s);

/** Multi source query: the Metrics Insights builder and editor. "Run" puts the query on the graph. */
export function QueryEditor({ row, onRun }: { row: GraphRow | null; onRun: (expression: string) => void }) {
  const { data } = useMetricsList();
  const metrics = useMemo(() => data?.metrics ?? [], [data]);
  const initial = row?.kind === "expression" ? row.expression : "";
  const [mode, setMode] = useState(initial ? "editor" : "builder");
  const [text, setText] = useState(initial);
  const [b, setB] = useState<Builder>({ namespace: "", metric: "", func: "AVG", filters: [], groupBy: [], orderFunc: "", order: "", limit: "" });
  const namespaces = [...new Set(metrics.map((m) => m.namespace))].sort();
  const inNs = metrics.filter((m) => m.namespace === b.namespace);
  const metricNames = [...new Set(inNs.map((m) => m.metricName))].sort();
  const keys = [...new Set(inNs.filter((m) => !b.metric || m.metricName === b.metric).flatMap((m) => m.dimensions.map((d) => d.name)))].sort();
  const valuesOf = (k: string) => [...new Set(inNs.flatMap((m) => m.dimensions.filter((d) => d.name === k).map((d) => d.value)))].sort();
  const built = buildQuery(b);
  const query = mode === "builder" ? built : text;
  const opt = (v: string) => ({ value: v, label: v });
  return (
    <SpaceBetween size="m">
      <SegmentedControl
        label="Query mode"
        selectedId={mode}
        options={[
          { id: "builder", text: "Builder" },
          { id: "editor", text: "Editor" },
        ]}
        onChange={({ detail }) => {
          if (detail.selectedId === "editor" && mode === "builder" && built) setText(built);
          setMode(detail.selectedId);
        }}
      />
      {mode === "builder" ? (
        <ColumnLayout columns={2}>
          <FormField label="Namespace">
            <Select selectedOption={b.namespace ? opt(b.namespace) : null} placeholder="Choose a namespace" filteringType="auto" options={namespaces.map(opt)} onChange={({ detail }) => setB({ ...b, namespace: detail.selectedOption.value!, metric: "", filters: [], groupBy: [] })} />
          </FormField>
          <FormField label="Metric name">
            <SpaceBetween direction="horizontal" size="xs">
              <Select selectedOption={opt(b.func)} options={FUNCS.map(opt)} onChange={({ detail }) => setB({ ...b, func: detail.selectedOption.value! })} ariaLabel="Aggregation" />
              <Select selectedOption={b.metric ? opt(b.metric) : null} placeholder="Choose a metric" filteringType="auto" disabled={!b.namespace} options={metricNames.map(opt)} onChange={({ detail }) => setB({ ...b, metric: detail.selectedOption.value! })} ariaLabel="Metric name" />
            </SpaceBetween>
          </FormField>
          <FormField label="Filter by - optional">
            <SpaceBetween size="xs">
              {b.filters.map((f, i) => (
                <SpaceBetween key={i} direction="horizontal" size="xs">
                  <Select selectedOption={f.key ? opt(f.key) : null} placeholder="Dimension" options={keys.map(opt)} onChange={({ detail }) => setB({ ...b, filters: b.filters.map((x, j) => (j === i ? { ...x, key: detail.selectedOption.value!, value: "" } : x)) })} ariaLabel="Filter dimension" />
                  <Select selectedOption={opt(f.op)} options={["=", "!="].map(opt)} onChange={({ detail }) => setB({ ...b, filters: b.filters.map((x, j) => (j === i ? { ...x, op: detail.selectedOption.value as "=" } : x)) })} ariaLabel="Operator" />
                  <Select selectedOption={f.value ? opt(f.value) : null} placeholder="Value" filteringType="auto" options={valuesOf(f.key).map(opt)} onChange={({ detail }) => setB({ ...b, filters: b.filters.map((x, j) => (j === i ? { ...x, value: detail.selectedOption.value! } : x)) })} ariaLabel="Filter value" />
                  <Button variant="icon" iconName="close" ariaLabel="Remove filter" onClick={() => setB({ ...b, filters: b.filters.filter((_, j) => j !== i) })} />
                </SpaceBetween>
              ))}
              <Button disabled={!b.metric} onClick={() => setB({ ...b, filters: [...b.filters, { key: "", op: "=", value: "" }] })}>
                Add filter
              </Button>
            </SpaceBetween>
          </FormField>
          <FormField label="Group by - optional">
            <Multiselect selectedOptions={b.groupBy.map(opt)} placeholder="Choose dimensions" options={keys.map(opt)} onChange={({ detail }) => setB({ ...b, groupBy: detail.selectedOptions.map((o) => o.value!) })} />
          </FormField>
          <FormField label="Order by - optional">
            <SpaceBetween direction="horizontal" size="xs">
              <Select selectedOption={opt(b.orderFunc || b.func)} options={FUNCS.map(opt)} onChange={({ detail }) => setB({ ...b, orderFunc: detail.selectedOption.value! })} ariaLabel="Order function" />
              <Select
                selectedOption={b.order ? opt(b.order) : { value: "", label: "None" }}
                options={[{ value: "", label: "None" }, opt("DESC"), opt("ASC")]}
                onChange={({ detail }) => setB({ ...b, order: detail.selectedOption.value as Builder["order"] })}
                ariaLabel="Order"
              />
            </SpaceBetween>
          </FormField>
          <FormField label="Limit - optional" constraintText="Up to 500 time series.">
            <Input type="number" value={b.limit} onChange={({ detail }) => setB({ ...b, limit: detail.value })} />
          </FormField>
        </ColumnLayout>
      ) : (
        <FormField label="Query" description='Metrics Insights SQL, for example SELECT AVG(CPUUtilization) FROM SCHEMA("AWS/EC2", InstanceId) GROUP BY InstanceId'>
          <Textarea value={text} rows={6} onChange={({ detail }) => setText(detail.value)} spellcheck={false} />
        </FormField>
      )}
      {query && (
        <Box>
          <Box variant="awsui-key-label">Query</Box>
          <Box variant="code">{query}</Box>
        </Box>
      )}
      <Box>
        <Button variant="primary" disabled={!/^\s*SELECT\s/i.test(query)} onClick={() => onRun(query)}>
          Run
        </Button>
      </Box>
    </SpaceBetween>
  );
}

// ---------- Options ----------

export function GraphOptions({ graph, onChange }: { graph: Graph; onChange: (g: Graph) => void }) {
  const num = (v: string) => (v === "" ? undefined : Number(v));
  const setAnn = (i: number, patch: Partial<HorizontalAnnotation>) => onChange({ ...graph, annotations: graph.annotations.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  const axis = (side: "left" | "right") => (
    <SpaceBetween size="xs">
      <Box variant="h4">{side === "left" ? "Left Y axis" : "Right Y axis"}</Box>
      <FormField label="Label">
        <Input value={graph.yAxis[side].label ?? ""} onChange={({ detail }) => onChange({ ...graph, yAxis: { ...graph.yAxis, [side]: { ...graph.yAxis[side], label: detail.value || undefined } } })} />
      </FormField>
      <SpaceBetween direction="horizontal" size="xs">
        <FormField label="Min">
          <Input type="number" value={graph.yAxis[side].min?.toString() ?? ""} onChange={({ detail }) => onChange({ ...graph, yAxis: { ...graph.yAxis, [side]: { ...graph.yAxis[side], min: num(detail.value) } } })} />
        </FormField>
        <FormField label="Max">
          <Input type="number" value={graph.yAxis[side].max?.toString() ?? ""} onChange={({ detail }) => onChange({ ...graph, yAxis: { ...graph.yAxis, [side]: { ...graph.yAxis[side], max: num(detail.value) } } })} />
        </FormField>
      </SpaceBetween>
    </SpaceBetween>
  );
  const minMaxError = (["left", "right"] as const).find((s) => graph.yAxis[s].min !== undefined && graph.yAxis[s].max !== undefined && graph.yAxis[s].min! > graph.yAxis[s].max!);
  return (
    <SpaceBetween size="l">
      <FormField label="Widget type">
        <Tiles value={graph.view} onChange={({ detail }) => onChange({ ...graph, view: detail.value as View })} items={VIEWS.map((v) => ({ value: v.value, label: v.label }))} columns={3} />
      </FormField>
      {graph.view === "gauge" && <Box color="text-body-secondary">A gauge shows each metric&apos;s latest value between the left Y axis Min and Max (0 to 100 when they aren&apos;t set).</Box>}
      <ColumnLayout columns={3}>
        {axis("left")}
        {axis("right")}
        <FormField label="Legend position">
          <Select
            selectedOption={{ value: graph.legend, label: { bottom: "Bottom", right: "Right", hidden: "Hidden" }[graph.legend] }}
            options={[
              { value: "bottom", label: "Bottom" },
              { value: "right", label: "Right" },
              { value: "hidden", label: "Hidden" },
            ]}
            onChange={({ detail }) => onChange({ ...graph, legend: detail.selectedOption.value as Graph["legend"] })}
          />
        </FormField>
      </ColumnLayout>
      {minMaxError && <Alert type="error">The {minMaxError} Y axis Min can&apos;t be more than its Max.</Alert>}
      <SpaceBetween size="xs">
        <Box variant="h4">Horizontal annotations</Box>
        {graph.annotations.map((a, i) => (
          <SpaceBetween key={i} direction="horizontal" size="xs" alignItems="end">
            <FormField label="Label">
              <Input value={a.label} onChange={({ detail }) => setAnn(i, { label: detail.value })} />
            </FormField>
            <FormField label="Value">
              <Input type="number" value={String(a.value)} onChange={({ detail }) => setAnn(i, { value: Number(detail.value) })} />
            </FormField>
            {a.fill === "between" && (
              <FormField label="Value">
                <Input type="number" value={String(a.value2 ?? a.value)} onChange={({ detail }) => setAnn(i, { value2: Number(detail.value) })} />
              </FormField>
            )}
            <FormField label="Fill">
              <Select
                selectedOption={{ value: a.fill, label: { none: "None", above: "Above", below: "Below", between: "Between" }[a.fill] }}
                options={["none", "above", "below", "between"].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }))}
                onChange={({ detail }) => setAnn(i, { fill: detail.selectedOption.value as HorizontalAnnotation["fill"] })}
              />
            </FormField>
            <FormField label="Axis">
              <Select
                selectedOption={{ value: a.yAxis, label: a.yAxis === "left" ? "Left" : "Right" }}
                options={[
                  { value: "left", label: "Left" },
                  { value: "right", label: "Right" },
                ]}
                onChange={({ detail }) => setAnn(i, { yAxis: detail.selectedOption.value as "left" })}
              />
            </FormField>
            <Checkbox checked={a.visible} onChange={({ detail }) => setAnn(i, { visible: detail.checked })}>
              Visible
            </Checkbox>
            <Button variant="icon" iconName="close" ariaLabel="Delete annotation" onClick={() => onChange({ ...graph, annotations: graph.annotations.filter((_, j) => j !== i) })} />
          </SpaceBetween>
        ))}
        <Box>
          <Button onClick={() => onChange({ ...graph, annotations: [...graph.annotations, { label: "", value: 0, fill: "none", yAxis: "left", visible: true }] })}>Add horizontal annotation</Button>
        </Box>
      </SpaceBetween>
    </SpaceBetween>
  );
}

// ---------- Source ----------

/** The graph as the JSON a dashboard widget or GetMetricWidgetImage uses. Editable. */
export function GraphSource({ graph, region, onChange }: { graph: Graph; region: string; onChange: (g: Graph) => void }) {
  const json = JSON.stringify(graphProperties(graph, region), null, 2);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const apply = () => {
    try {
      const p = JSON.parse(text ?? json);
      if (!p || typeof p !== "object" || !Array.isArray(p.metrics)) throw new Error("The source needs a metrics array.");
      const rows = rowsFromWidgetMetrics(p.metrics, { stat: typeof p.stat === "string" ? p.stat : "Average", period: typeof p.period === "number" ? p.period : 300 });
      const view: View = p.stacked ? "stacked" : (["timeSeries", "singleValue", "gauge", "bar", "pie"].includes(p.view) ? p.view : "timeSeries");
      const next: Graph = { ...graph, title: typeof p.title === "string" ? p.title : graph.title, view, rows };
      const e = graphError(next);
      if (e) throw new Error(e);
      onChange(next);
      setText(null);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <SpaceBetween size="s">
      <Textarea value={text ?? json} rows={16} spellcheck={false} onChange={({ detail }) => setText(detail.value)} ariaLabel="Graph source" />
      {error && <Alert type="error">{error}</Alert>}
      <SpaceBetween direction="horizontal" size="xs">
        <Button onClick={apply} disabled={text === null}>
          Update
        </Button>
        <Button variant="link" onClick={() => setText(null)} disabled={text === null}>
          Reset
        </Button>
      </SpaceBetween>
    </SpaceBetween>
  );
}

// ---------- Workspace ----------

/** The All metrics tabs: Browse, Multi source query, Graphed metrics, Options, Source. */
export function MetricsTabs({ graph, onChange, series, region, tabs = ["browse", "query", "graphed", "options", "source"], defaults, single }: {
  graph: Graph;
  onChange: (g: Graph) => void;
  series?: Series[];
  region: string;
  tabs?: ("browse" | "query" | "graphed" | "options" | "source")[];
  defaults?: { stat?: string; period?: number };
  single?: { returnId: string; onReturnId: (id: string) => void };
}) {
  const [tab, setTab] = useState(graph.rows.length ? "graphed" : "browse");
  const [queryRow, setQueryRow] = useState<GraphRow | null>(null);
  const toggle = (m: MetricId, on: boolean) => {
    if (on) {
      const row = newMetricRow(m, graph.rows, defaults);
      const rows = single ? [...graph.rows.filter((r) => r.kind !== "metric" || graph.rows.some((x) => x.kind === "expression" && x.expression.includes(r.id))), row] : [...graph.rows, row];
      onChange({ ...graph, rows });
      if (single && !graph.rows.some((r) => r.kind === "expression")) single.onReturnId(row.id);
    } else onChange({ ...graph, rows: graph.rows.filter((r) => !(r.kind === "metric" && metricKey(r) === metricKey(m))) });
  };
  const runQuery = (expression: string) => {
    const existing = queryRow && graph.rows.find((r) => r.id === queryRow.id);
    const row: GraphRow = existing?.kind === "expression" ? { ...existing, expression } : { kind: "expression", id: nextId(graph.rows, "q"), expression, label: "", visible: true, yAxis: "left", period: 300 };
    const rows = existing ? graph.rows.map((r) => (r.id === row.id ? row : r)) : [...graph.rows, row];
    onChange({ ...graph, rows });
    if (single) single.onReturnId(row.id);
    setQueryRow(row);
    setTab("graphed");
  };
  const all = {
    browse: { id: "browse", label: "Browse", content: <MetricBrowser rows={graph.rows} onToggle={toggle} single={Boolean(single)} /> },
    query: { id: "query", label: "Multi source query", content: <QueryEditor key={queryRow?.id ?? "new"} row={queryRow} onRun={runQuery} /> },
    graphed: {
      id: "graphed",
      label: `Graphed metrics (${graph.rows.length})`,
      content: (
        <GraphedMetrics
          rows={graph.rows}
          series={series}
          single={single}
          onChange={(rows) => onChange({ ...graph, rows })}
          onQuery={(r) => {
            setQueryRow(r.kind === "expression" && r.expression ? r : null);
            setTab("query");
          }}
        />
      ),
    },
    options: { id: "options", label: "Options", content: <GraphOptions graph={graph} onChange={onChange} /> },
    source: { id: "source", label: "Source", content: <GraphSource graph={graph} region={region} onChange={onChange} /> },
  };
  return (
    <Container>
      <Tabs activeTabId={tab} onChange={({ detail }) => setTab(detail.activeTabId)} tabs={tabs.map((t) => all[t])} />
    </Container>
  );
}
