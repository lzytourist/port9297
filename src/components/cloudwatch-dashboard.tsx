"use client";

import { Fragment, useState } from "react";
import useSWR from "swr";
import Alert from "@cloudscape-design/components/alert";
import BarChart from "@cloudscape-design/components/bar-chart";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Link from "@cloudscape-design/components/link";
import Modal from "@cloudscape-design/components/modal";
import Multiselect from "@cloudscape-design/components/multiselect";
import PieChart from "@cloudscape-design/components/pie-chart";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Textarea from "@cloudscape-design/components/textarea";
import Tiles from "@cloudscape-design/components/tiles";
import { MetricsTabs } from "@/components/cloudwatch-metrics";
import { alarmHref, AlarmStateIndicator, GraphView, useMetricData, type TimeZone } from "@/components/cloudwatch";
import { useApi, useInstance } from "@/components/InstanceProvider";
import { api } from "@/lib/api";
import {
  autoPeriod,
  buildLogWidgetQuery,
  emptyGraph,
  graphError,
  parseDashboardBody,
  parseLogWidgetQuery,
  parseMarkdown,
  resolveRange,
  STATE_LABELS,
  widgetToJson,
  type DashboardBody,
  type Graph,
  type MdInline,
  type TimeRange,
  type View,
  type Widget,
} from "@/lib/cloudwatch";
import type { LogGroupSummary } from "@/lib/logs";
import type { AlarmSummary } from "@/server/services/cloudwatch";

export const ROW_PX = 40;

// ---------- Widget content ----------

export interface WidgetContext {
  range: TimeRange;
  tz: TimeZone;
  periodOverride?: "auto" | "inherit";
  refresh: number;
  height: number;
}

export function widgetTitle(w: Widget): string {
  if (w.type === "metric") return w.graph.title;
  if (w.type === "alarm" || w.type === "log") return w.title;
  if (w.type === "other") return String((w.raw.properties as { title?: string } | undefined)?.title ?? `${String(w.raw.type ?? "Widget")} widget`);
  return "";
}

export function WidgetContent({ w, ctx }: { w: Widget; ctx: WidgetContext }) {
  if (w.type === "metric") return <MetricWidget w={w} ctx={ctx} />;
  if (w.type === "text") return <Markdown text={w.markdown} />;
  if (w.type === "alarm") return <AlarmWidget w={w} ctx={ctx} />;
  if (w.type === "log") return <LogWidget w={w} ctx={ctx} />;
  return (
    <Box color="text-body-secondary">
      This console can&apos;t show {String(w.raw.type ?? "this")} widgets. It&apos;s kept as it is in the dashboard source.
    </Box>
  );
}

function MetricWidget({ w, ctx }: { w: Extract<Widget, { type: "metric" }>; ctx: WidgetContext }) {
  const auto = ctx.periodOverride !== "inherit";
  const period = auto ? autoPeriod(ctx.range) : (w.period ?? 300);
  const rows = auto ? w.graph.rows.map((r) => (r.kind === "metric" ? { ...r, period: Math.max(r.period, period) } : r)) : w.graph.rows;
  const { data, isLoading, error } = useMetricData(rows, ctx.range, { period, refreshInterval: ctx.refresh });
  return <GraphView graph={{ ...w.graph, rows }} series={data?.series} range={ctx.range} tz={ctx.tz} loading={isLoading} error={error?.message} height={Math.max(60, ctx.height - (w.graph.legend === "hidden" ? 40 : 90))} />;
}

function Inline({ parts }: { parts: MdInline[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.kind === "bold" ? (
          <b key={i}>{p.text}</b>
        ) : p.kind === "italic" ? (
          <i key={i}>{p.text}</i>
        ) : p.kind === "code" ? (
          <code key={i}>{p.text}</code>
        ) : p.kind === "link" ? (
          <Link key={i} href={p.href} external={/^https?:/.test(p.href)}>
            {p.text}
          </Link>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </>
  );
}

/** Text widgets: a safe subset of markdown, rendered as React elements (no HTML). */
export function Markdown({ text }: { text: string }) {
  const blocks = parseMarkdown(text);
  if (!blocks.length) return <Box color="text-body-secondary">Empty text widget.</Box>;
  return (
    <Box variant="div">
      <div style={{ overflowWrap: "anywhere" }}>
      {blocks.map((b, i) => {
        if (b.kind === "heading") {
          const variant = (["h1", "h2", "h3", "h4", "h5", "h5"] as const)[b.level - 1];
          return (
            <Box key={i} variant={variant} padding={{ top: "xs" }}>
              <Inline parts={b.inline} />
            </Box>
          );
        }
        if (b.kind === "paragraph")
          return (
            <Box key={i} variant="p">
              <Inline parts={b.inline} />
            </Box>
          );
        if (b.kind === "code")
          return (
            <pre key={i} style={{ margin: "4px 0", fontSize: 12, whiteSpace: "pre-wrap" }}>
              {b.text}
            </pre>
          );
        if (b.kind === "rule") return <hr key={i} />;
        const Tag = b.ordered ? "ol" : "ul";
        return (
          <Tag key={i} style={{ margin: "4px 0", paddingInlineStart: 20 }}>
            {b.items.map((it, j) => (
              <li key={j}>
                <Inline parts={it} />
              </li>
            ))}
          </Tag>
        );
      })}
      </div>
    </Box>
  );
}

function AlarmWidget({ w, ctx }: { w: Extract<Widget, { type: "alarm" }>; ctx: WidgetContext }) {
  const { data, isLoading } = useApi<{ alarms: AlarmSummary[] }>("/api/cloudwatch/alarms", { refreshInterval: ctx.refresh ? ctx.refresh * 1000 : 60000 });
  const byArn = new Map((data?.alarms ?? []).map((a) => [a.arn, a]));
  let rows = w.alarms.map((arn) => byArn.get(arn) ?? ({ arn, name: arn.split(":alarm:").pop() ?? arn, state: "" } as unknown as AlarmSummary));
  if (w.states.length) rows = rows.filter((a) => w.states.includes(a.state));
  if (w.sortBy === "stateUpdatedTimestamp") rows = [...rows].sort((a, b) => (b.stateUpdated ?? "").localeCompare(a.stateUpdated ?? ""));
  else rows = [...rows].sort((a, b) => ["ALARM", "INSUFFICIENT_DATA", "OK", ""].indexOf(a.state) - ["ALARM", "INSUFFICIENT_DATA", "OK", ""].indexOf(b.state));
  if (isLoading) return <StatusIndicator type="loading">Loading alarms</StatusIndicator>;
  if (!rows.length) return <Box color="text-body-secondary">No alarms{w.states.length ? " in the chosen states" : ""}.</Box>;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 8 }}>
      {rows.map((a) => (
        <div key={a.arn} style={{ borderLeft: `4px solid ${a.state === "ALARM" ? "#d91515" : a.state === "OK" ? "#037f0c" : "#8d99a8"}`, paddingLeft: 8 }}>
          <Link href={alarmHref(a.name)}>{a.name}</Link>
          <div>{a.state ? <AlarmStateIndicator state={a.state} /> : <Box color="text-status-error">Not found</Box>}</div>
        </div>
      ))}
    </div>
  );
}

function LogWidget({ w, ctx }: { w: Extract<Widget, { type: "log" }>; ctx: WidgetContext }) {
  const { port, region } = useInstance();
  const { groups, query } = parseLogWidgetQuery(w.query);
  const { data, error, isLoading } = useSWR<{ rows: Record<string, string>[]; status: string }>(
    port && groups.length && query ? ["log-widget", w.query, JSON.stringify(ctx.range), port, region] : null,
    () => {
      const { start, end } = resolveRange(ctx.range);
      return api("/api/logs/insights", { method: "POST", body: JSON.stringify({ groups, query, startTime: start.getTime() / 1000, endTime: end.getTime() / 1000 }) });
    },
    { refreshInterval: ctx.refresh ? ctx.refresh * 1000 : 0 },
  );
  if (!groups.length) return <Box color="text-body-secondary">Choose log groups for this widget.</Box>;
  if (error) return <Box color="text-status-error">{error.message}</Box>;
  if (isLoading || !data) return <StatusIndicator type="loading">Running query</StatusIndicator>;
  const rows = data.rows;
  if (!rows.length) return <Box color="text-body-secondary">No data found.</Box>;
  const cols = Object.keys(rows[0]);
  const numeric = cols.filter((c) => rows.every((r) => r[c] === undefined || !Number.isNaN(Number(r[c]))));
  const label = cols.find((c) => !numeric.includes(c));
  if ((w.view === "bar" || w.view === "pie") && label && numeric.length) {
    const v = numeric[0];
    if (w.view === "pie") return <PieChart data={rows.map((r) => ({ title: r[label], value: Number(r[v]) }))} size="small" hideFilter variant="donut" ariaLabel={w.title} />;
    return <BarChart series={[{ type: "bar", title: v, data: rows.map((r) => ({ x: r[label], y: Number(r[v]) })) }]} xScaleType="categorical" height={Math.max(60, ctx.height - 90)} hideFilter hideLegend ariaLabel={w.title} />;
  }
  return (
    <div style={{ maxHeight: ctx.height, overflow: "auto" }}>
      <Table variant="embedded" wrapLines items={rows.slice(0, 200)} columnDefinitions={cols.map((c) => ({ id: c, header: c, cell: (r: Record<string, string>) => r[c] }))} />
    </div>
  );
}

// ---------- Add / edit widget ----------

type Kind = View | "text" | "alarm" | "log";
const KINDS: { value: Kind; label: string; description: string }[] = [
  { value: "timeSeries", label: "Line", description: "Compare metrics over time" },
  { value: "stacked", label: "Stacked area", description: "Compare the total over time" },
  { value: "singleValue", label: "Number", description: "Instantly see the latest value" },
  { value: "gauge", label: "Gauge", description: "See a value within a range" },
  { value: "bar", label: "Bar", description: "Compare categories of data" },
  { value: "pie", label: "Pie", description: "See proportions within the whole" },
  { value: "text", label: "Text", description: "Free text with markdown formatting" },
  { value: "alarm", label: "Alarm status", description: "See the state of alarms" },
  { value: "log", label: "Logs table", description: "Explore results from Logs Insights" },
];

const kindOf = (w: Widget): Kind => (w.type === "metric" ? w.graph.view : (w.type as Kind));

/** "Add widget": choose the widget type, then configure it. Also edits an existing widget. */
export function WidgetModal({ initial, region, range, onSave, onDismiss }: { initial?: Widget; region: string; range: TimeRange; onSave: (w: Widget) => void; onDismiss: () => void }) {
  const [kind, setKind] = useState<Kind | null>(initial ? kindOf(initial) : null);
  const [chosen, setChosen] = useState<Kind>("timeSeries");
  const box = initial ? { x: initial.x, y: initial.y, width: initial.width, height: initial.height } : { x: 0, y: 0, width: 6, height: 6 };
  if (!kind) {
    return (
      <Modal
        visible
        size="large"
        header="Add widget"
        onDismiss={onDismiss}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={onDismiss}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => setKind(chosen)}>
                Next
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <FormField label="Widget type">
          <Tiles value={chosen} onChange={({ detail }) => setChosen(detail.value as Kind)} items={KINDS} columns={3} />
        </FormField>
      </Modal>
    );
  }
  if (kind === "text") return <TextEditor initial={initial?.type === "text" ? initial : undefined} box={box} onSave={onSave} onDismiss={onDismiss} />;
  if (kind === "alarm") return <AlarmWidgetEditor initial={initial?.type === "alarm" ? initial : undefined} box={box} onSave={onSave} onDismiss={onDismiss} />;
  if (kind === "log") return <LogWidgetEditor initial={initial?.type === "log" ? initial : undefined} region={region} range={range} box={box} onSave={onSave} onDismiss={onDismiss} />;
  return <MetricWidgetEditor initial={initial?.type === "metric" ? initial : undefined} view={kind} region={region} range={range} box={box} onSave={onSave} onDismiss={onDismiss} />;
}

type Box_ = { x: number; y: number; width: number; height: number };

function EditorFrame({ title, editing, disabled, onSave, onDismiss, children, size = "large" }: { title: string; editing: boolean; disabled?: boolean; onSave: () => void; onDismiss: () => void; children: React.ReactNode; size?: "large" | "max" }) {
  return (
    <Modal
      visible
      size={size}
      header={title}
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Cancel
            </Button>
            <Button variant="primary" disabled={disabled} onClick={onSave}>
              {editing ? "Update widget" : "Create widget"}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      {children}
    </Modal>
  );
}

function MetricWidgetEditor({ initial, view, region, range, box, onSave, onDismiss }: { initial?: Extract<Widget, { type: "metric" }>; view: View; region: string; range: TimeRange; box: Box_; onSave: (w: Widget) => void; onDismiss: () => void }) {
  const [graph, setGraph] = useState<Graph>(initial?.graph ?? { ...emptyGraph(), view });
  const { data } = useMetricData(graph.rows, range);
  const problem = graph.rows.length ? graphError(graph) : "Add a metric.";
  return (
    <EditorFrame title={initial ? "Edit graph" : "Add metric graph"} editing={Boolean(initial)} disabled={Boolean(problem)} size="max" onDismiss={onDismiss} onSave={() => onSave({ type: "metric", ...box, graph, region: initial?.region ?? region, stat: initial?.stat, period: initial?.period })}>
      <SpaceBetween size="m">
        <Container header={<Header variant="h3">{graph.title || "Untitled graph"}</Header>}>
          <GraphView graph={graph} series={data?.series} range={range} tz="utc" height={200} />
        </Container>
        <FormField label="Widget title">
          <Input value={graph.title} onChange={({ detail }) => setGraph({ ...graph, title: detail.value })} />
        </FormField>
        <MetricsTabs graph={graph} onChange={setGraph} series={data?.series} region={region} />
      </SpaceBetween>
    </EditorFrame>
  );
}

function TextEditor({ initial, box, onSave, onDismiss }: { initial?: Extract<Widget, { type: "text" }>; box: Box_; onSave: (w: Widget) => void; onDismiss: () => void }) {
  const [markdown, setMarkdown] = useState(initial?.markdown ?? "# Heading\n\nA paragraph with **bold**, *italic*, `code` and a [link](https://docs.aws.amazon.com/cloudwatch/).\n\n- item\n- item");
  const [transparent, setTransparent] = useState(initial?.background === "transparent");
  return (
    <EditorFrame title={initial ? "Edit text widget" : "Add text widget"} editing={Boolean(initial)} disabled={!markdown.trim()} onDismiss={onDismiss} onSave={() => onSave({ type: "text", ...box, markdown, background: transparent ? "transparent" : "solid" })}>
      <SpaceBetween size="m">
        <FormField label="Markdown" description="Headings (#), **bold**, *italic*, `code`, lists, --- rules and [links](https://...).">
          <Textarea value={markdown} rows={10} onChange={({ detail }) => setMarkdown(detail.value)} spellcheck={false} />
        </FormField>
        <Checkbox checked={transparent} onChange={({ detail }) => setTransparent(detail.checked)}>
          Transparent background
        </Checkbox>
        <Container header={<Header variant="h3">Preview</Header>}>
          <Markdown text={markdown} />
        </Container>
      </SpaceBetween>
    </EditorFrame>
  );
}

function AlarmWidgetEditor({ initial, box, onSave, onDismiss }: { initial?: Extract<Widget, { type: "alarm" }>; box: Box_; onSave: (w: Widget) => void; onDismiss: () => void }) {
  const { data } = useApi<{ alarms: AlarmSummary[] }>("/api/cloudwatch/alarms");
  const [title, setTitle] = useState(initial?.title ?? "Alarm status");
  const [alarms, setAlarms] = useState<string[]>(initial?.alarms ?? []);
  const [sortBy, setSortBy] = useState(initial?.sortBy ?? "default");
  const [states, setStates] = useState<string[]>(initial?.states ?? []);
  const byArn = new Map((data?.alarms ?? []).map((a) => [a.arn, a]));
  const stateOpts = ["ALARM", "INSUFFICIENT_DATA", "OK"].map((s) => ({ value: s, label: STATE_LABELS[s] }));
  return (
    <EditorFrame title={initial ? "Edit alarm status widget" : "Add alarm status widget"} editing={Boolean(initial)} disabled={!alarms.length || alarms.length > 100} onDismiss={onDismiss} onSave={() => onSave({ type: "alarm", ...box, title, alarms, sortBy, states })}>
      <SpaceBetween size="m">
        <FormField label="Widget title">
          <Input value={title} onChange={({ detail }) => setTitle(detail.value)} />
        </FormField>
        <FormField label="Alarms" constraintText="Up to 100 alarms.">
          <Multiselect
            selectedOptions={alarms.map((arn) => ({ value: arn, label: byArn.get(arn)?.name ?? arn.split(":alarm:").pop() ?? arn }))}
            options={(data?.alarms ?? []).map((a) => ({ value: a.arn, label: a.name, description: STATE_LABELS[a.state] }))}
            filteringType="auto"
            placeholder="Choose alarms"
            statusType={data ? "finished" : "loading"}
            onChange={({ detail }) => setAlarms(detail.selectedOptions.map((o) => o.value!))}
          />
        </FormField>
        <FormField label="Sort by">
          <Select
            selectedOption={sortBy === "default" ? { value: "default", label: "Alarm state (In alarm first)" } : { value: "stateUpdatedTimestamp", label: "Last state update" }}
            options={[
              { value: "default", label: "Alarm state (In alarm first)" },
              { value: "stateUpdatedTimestamp", label: "Last state update" },
            ]}
            onChange={({ detail }) => setSortBy(detail.selectedOption.value as typeof sortBy)}
          />
        </FormField>
        <FormField label="Show only these states - optional">
          <Multiselect selectedOptions={stateOpts.filter((o) => states.includes(o.value))} options={stateOpts} placeholder="All states" onChange={({ detail }) => setStates(detail.selectedOptions.map((o) => o.value!))} />
        </FormField>
      </SpaceBetween>
    </EditorFrame>
  );
}

function LogWidgetEditor({ initial, region, range, box, onSave, onDismiss }: { initial?: Extract<Widget, { type: "log" }>; region: string; range: TimeRange; box: Box_; onSave: (w: Widget) => void; onDismiss: () => void }) {
  const { data } = useApi<{ groups: LogGroupSummary[] }>("/api/logs/groups");
  const parsed = parseLogWidgetQuery(initial?.query ?? "");
  const [title, setTitle] = useState(initial?.title ?? "Logs");
  const [groups, setGroups] = useState<string[]>(parsed.groups);
  const [query, setQuery] = useState(parsed.query || "fields @timestamp, @message\n| sort @timestamp desc\n| limit 20");
  const [view, setView] = useState(initial?.view ?? "table");
  const w: Extract<Widget, { type: "log" }> = { type: "log", ...box, title, region: initial?.region ?? region, query: buildLogWidgetQuery(groups, query), view };
  const [preview, setPreview] = useState<Extract<Widget, { type: "log" }> | null>(null);
  return (
    <EditorFrame title={initial ? "Edit logs widget" : "Add logs table"} editing={Boolean(initial)} disabled={!groups.length || !query.trim()} onDismiss={onDismiss} onSave={() => onSave(w)}>
      <SpaceBetween size="m">
        <FormField label="Widget title">
          <Input value={title} onChange={({ detail }) => setTitle(detail.value)} />
        </FormField>
        <FormField label="Log groups">
          <Multiselect selectedOptions={groups.map((g) => ({ value: g, label: g }))} options={(data?.groups ?? []).map((g) => ({ value: g.name, label: g.name }))} filteringType="auto" placeholder="Choose log groups" statusType={data ? "finished" : "loading"} onChange={({ detail }) => setGroups(detail.selectedOptions.map((o) => o.value!))} />
        </FormField>
        <FormField label="Query" description="Logs Insights query language.">
          <Textarea value={query} rows={5} spellcheck={false} onChange={({ detail }) => setQuery(detail.value)} />
        </FormField>
        <FormField label="Visualization">
          <Select
            selectedOption={{ value: view, label: { table: "Table", timeSeries: "Line", bar: "Bar", pie: "Pie" }[view] }}
            options={[
              { value: "table", label: "Table" },
              { value: "bar", label: "Bar" },
              { value: "pie", label: "Pie" },
            ]}
            onChange={({ detail }) => setView(detail.selectedOption.value as typeof view)}
          />
        </FormField>
        <Box>
          <Button disabled={!groups.length || !query.trim()} onClick={() => setPreview(w)}>
            Run query
          </Button>
        </Box>
        {preview && (
          <Container header={<Header variant="h3">Preview</Header>}>
            <LogWidget w={preview} ctx={{ range, tz: "utc", refresh: 0, height: 260 }} />
          </Container>
        )}
      </SpaceBetween>
    </EditorFrame>
  );
}

// ---------- Source ----------

/** Actions > View/edit source: the dashboard body JSON. */
export function SourceModal({ body, onApply, onDismiss }: { body: DashboardBody; onApply: (b: DashboardBody) => void; onDismiss: () => void }) {
  const json = JSON.stringify({ ...body.extra, ...(body.start ? { start: body.start } : {}), ...(body.end ? { end: body.end } : {}), ...(body.periodOverride ? { periodOverride: body.periodOverride } : {}), widgets: body.widgets.map(widgetToJson) }, null, 2);
  const [text, setText] = useState(json);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal
      visible
      size="large"
      header="Dashboard source"
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                try {
                  const raw = JSON.parse(text);
                  if (!raw || typeof raw !== "object" || !Array.isArray(raw.widgets)) throw new Error("The source must be a JSON object with a widgets array.");
                  onApply(parseDashboardBody(text));
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              Update
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="s">
        <Box color="text-body-secondary">The JSON the dashboard is saved as (PutDashboard). Widgets use a 24-column grid: x, y, width and height.</Box>
        <Textarea value={text} rows={22} spellcheck={false} onChange={({ detail }) => setText(detail.value)} ariaLabel="Dashboard source" />
        {error && <Alert type="error">{error}</Alert>}
      </SpaceBetween>
    </Modal>
  );
}
