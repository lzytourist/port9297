"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import KeyValuePairs from "@cloudscape-design/components/key-value-pairs";
import Link from "@cloudscape-design/components/link";
import Modal from "@cloudscape-design/components/modal";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Spinner from "@cloudscape-design/components/spinner";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { ActionsSummary, CwTagsModal } from "@/components/cloudwatch-alarms";
import { alarmHref, AlarmStateIndicator, cwCrumbs, editHref, encodeState, GraphView, metricsHref, RangeControls, refreshAlarms, useMetricData, type TimeZone } from "@/components/cloudwatch";
import { TagsTable } from "@/components/ec2";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { BAND_COMPARISONS, COMPARISONS, emptyGraph, MISSING_DATA, nextId, periodLabel, ruleAlarms, TYPE_LABELS, type Graph, type GraphRow, type TimeRange } from "@/lib/cloudwatch";
import type { AlarmDetails, AlarmSummary } from "@/server/services/cloudwatch";

const HISTORY_TYPES = [
  { value: "", label: "All types" },
  { value: "StateUpdate", label: "State update" },
  { value: "ConfigurationUpdate", label: "Configuration update" },
  { value: "Action", label: "Action" },
];

function AlarmDetailsView() {
  const params = useSearchParams();
  const router = useRouter();
  const name = params.get("name") ?? "";
  const tab = params.get("tab") ?? "details";
  useBreadcrumbs(cwCrumbs("alarms", { text: name, href: alarmHref(name) }));
  const run = useAction();
  const path = `/api/cloudwatch/alarm?name=${encodeURIComponent(name)}`;
  const { data: a, error, mutate } = useApi<AlarmDetails>(name ? path : null, { refreshInterval: 15000 });
  const [deleting, setDeleting] = useState(false);
  const [tagging, setTagging] = useState(false);
  if (error) return <Alert type="error" header="Couldn't load the alarm">{error.message}</Alert>;
  if (!a) return <Spinner size="large" />;
  const setActions = async (enabled: boolean) => {
    const r = await run(() => api("/api/cloudwatch/alarms", { method: "PUT", body: JSON.stringify({ names: [a.name], actionsEnabled: enabled }) }), `${enabled ? "Enabled" : "Disabled"} actions for ${a.name}.`);
    if (r.ok) await Promise.all([mutate(), refreshAlarms()]);
  };
  const ruleChildren = a.composite ? ruleAlarms(a.composite.rule) : [];
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <ButtonDropdown
              items={[
                { id: "copy", text: "Copy" },
                { id: "delete", text: "Delete" },
                { id: a.actionsEnabled ? "disable" : "enable", text: a.actionsEnabled ? "Disable actions" : "Enable actions" },
                { id: "mute", text: "Create mute rule" },
                ...(a.metricAlarm ? [{ id: "metrics", text: "View in metrics" }] : []),
              ]}
              onItemClick={({ detail }) => {
                if (detail.id === "copy") router.push(editHref(a, true));
                else if (detail.id === "delete") setDeleting(true);
                else if (detail.id === "enable" || detail.id === "disable") void setActions(detail.id === "enable");
                else if (detail.id === "mute") router.push(`/cloudwatch/alarms/mute-rules/create?alarms=${encodeState([a.name])}`);
                else if (detail.id === "metrics") router.push(metricsHref({ ...emptyGraph(), title: a.name, rows: a.metricAlarm!.rows }));
              }}
            >
              Actions
            </ButtonDropdown>
            <Button variant="primary" onClick={() => router.push(editHref(a))}>
              Edit
            </Button>
          </SpaceBetween>
        }
      >
        {a.name}
      </Header>
      {a.metricAlarm && <AlarmGraph a={a} />}
      <Container header={<Header variant="h2">Summary</Header>}>
        <KeyValuePairs
          columns={4}
          items={[
            { label: "State", value: <AlarmStateIndicator state={a.state} /> },
            { label: "Type", value: TYPE_LABELS[a.type] },
            { label: "Last state update", value: a.stateUpdated ? formatDate(a.stateUpdated) : "-" },
            { label: "Actions", value: a.actionsEnabled ? (a.hasActions ? "Actions enabled" : "No actions") : "Actions disabled" },
            { label: "State reason", value: a.stateReason || "-" },
            { label: "Conditions", value: a.conditions || "-" },
            { label: "Description", value: a.description ? <Box variant="p" color="inherit"><span style={{ whiteSpace: "pre-wrap" }}>{a.description}</span></Box> : "-" },
            { label: "ARN", value: <Box variant="code" fontSize="body-s">{a.arn}</Box> },
          ]}
        />
      </Container>
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => router.replace(alarmHref(a.name, detail.activeTabId))}
        tabs={[
          { id: "details", label: "Details", content: <DetailsTab a={a} children_={ruleChildren} /> },
          {
            id: "actions",
            label: "Actions",
            content: (
              <Container header={<Header variant="h2" actions={<Button onClick={() => router.push(editHref(a))}>Edit</Button>}>Actions</Header>}>
                <SpaceBetween size="m">
                  <ActionsSummary actions={a.actions} enabled={a.actionsEnabled} />
                  {a.composite?.suppressor && (
                    <KeyValuePairs
                      columns={3}
                      items={[
                        { label: "Actions suppressor", value: <ConsoleLink href={alarmHref(a.composite.suppressor)}>{a.composite.suppressor}</ConsoleLink> },
                        { label: "Wait period", value: `${a.composite.waitPeriod ?? 0} seconds` },
                        { label: "Extension period", value: `${a.composite.extensionPeriod ?? 0} seconds` },
                        ...(a.composite.suppressed !== undefined ? [{ label: "Actions suppressed", value: a.composite.suppressed ? `Yes${a.composite.suppressedReason ? `: ${a.composite.suppressedReason}` : ""}` : "No" }] : []),
                      ]}
                    />
                  )}
                </SpaceBetween>
              </Container>
            ),
          },
          { id: "history", label: "History", content: <HistoryTab name={a.name} /> },
          { id: "parents", label: "Parent alarms", content: <ParentsTab name={a.name} /> },
          { id: "tags", label: "Tags", content: <TagsTable tags={a.tags} onManage={() => setTagging(true)} /> },
        ]}
      />
      <ConfirmModal
        visible={deleting}
        title="Delete alarm"
        confirmLabel="Delete"
        confirmPhrase="delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const r = await run(() => api("/api/cloudwatch/alarms", { method: "DELETE", body: JSON.stringify({ names: [a.name] }) }), `Successfully deleted alarm ${a.name}.`, { successPath: "/cloudwatch/alarms" });
          setDeleting(false);
          if (r.ok) {
            await refreshAlarms();
            router.push("/cloudwatch/alarms");
          }
        }}
      >
        <Box>
          Are you sure you want to delete <b>{a.name}</b>? To confirm, type <i>delete</i>.
        </Box>
      </ConfirmModal>
      {tagging && <CwTagsModal arn={a.arn} tags={a.tags} onDismiss={() => setTagging(false)} onSaved={() => mutate()} />}
    </SpaceBetween>
  );
}

/** The alarm's metric (or expression) with its threshold line or anomaly band. */
function AlarmGraph({ a }: { a: AlarmDetails }) {
  const spec = a.metricAlarm!;
  const [range, setRange] = useState<TimeRange>({ type: "relative", minutes: 180 });
  const [tz, setTz] = useState<TimeZone>("utc");
  const band: GraphRow[] = spec.thresholdType === "anomaly" ? [{ kind: "expression", id: nextId(spec.rows, "ad"), expression: `ANOMALY_DETECTION_BAND(${spec.returnId}, ${spec.bandWidth})`, label: "Expected", visible: true, yAxis: "left" }] : [];
  const rows = [...spec.rows.map((r) => ({ ...r, visible: r.id === spec.returnId })), ...band];
  const { data, isLoading, error, mutate } = useMetricData(rows, range, { period: spec.period, refreshInterval: 60 });
  const graph: Graph = { ...emptyGraph(), title: a.name, rows };
  return (
    <Container header={<Header variant="h2" description={<RangeControls range={range} onRange={setRange} tz={tz} onTz={setTz} onRefresh={() => mutate()} />}>Graph</Header>}>
      <GraphView graph={graph} series={data?.series} range={range} tz={tz} loading={isLoading} error={error?.message} thresholds={spec.thresholdType === "static" && spec.threshold !== undefined ? [{ title: `${a.name} threshold`, y: spec.threshold }] : []} />
    </Container>
  );
}

function DetailsTab({ a, children_ }: { a: AlarmDetails; children_: string[] }) {
  const s = a.metricAlarm;
  if (s) {
    const watched = s.rows.find((r) => r.id === s.returnId);
    const cmp = [...COMPARISONS, ...BAND_COMPARISONS].find((c) => c.value === s.comparison);
    return (
      <Container header={<Header variant="h2">Details</Header>}>
        <KeyValuePairs
          columns={3}
          items={[
            { label: "Name", value: a.name },
            { label: "Type", value: "Metric alarm" },
            { label: "Threshold", value: s.thresholdType === "anomaly" ? `Anomaly detection band (width ${s.bandWidth}): ${cmp?.label}` : `${cmp?.label ?? s.comparison} ${s.threshold}` },
            ...(watched?.kind === "metric"
              ? [
                  { label: "Namespace", value: watched.namespace },
                  { label: "Metric name", value: watched.metricName },
                  { label: "Dimensions", value: watched.dimensions.map((d) => `${d.name} = ${d.value}`).join(", ") || "-" },
                  { label: "Statistic", value: watched.stat },
                ]
              : [{ label: "Expression", value: watched?.kind === "expression" ? <Box variant="code">{watched.expression}</Box> : "-" }]),
            ...(s.rows.length > 1 ? [{ label: "Metrics", value: s.rows.map((r) => (r.kind === "metric" ? `${r.id}: ${r.namespace} ${r.metricName} (${r.stat})` : `${r.id}: ${r.expression}`)).join("; ") }] : []),
            { label: "Period", value: periodLabel(s.period) },
            { label: "Datapoints to alarm", value: `${s.datapointsToAlarm} out of ${s.evaluationPeriods}` },
            { label: "Missing data treatment", value: MISSING_DATA.find((m) => m.value === s.missing)?.label ?? s.missing },
            { label: "Percentiles with low samples", value: s.lowSample },
            { label: "Last change", value: a.configUpdated ? formatDate(a.configUpdated) : "-" },
          ]}
        />
      </Container>
    );
  }
  if (a.composite) {
    return (
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Details</Header>}>
          <KeyValuePairs
            columns={2}
            items={[
              { label: "Name", value: a.name },
              { label: "Type", value: "Composite alarm" },
              { label: "Alarm rule", value: <Box variant="code"><span style={{ whiteSpace: "pre-wrap" }}>{a.composite.rule}</span></Box> },
              { label: "Last change", value: a.configUpdated ? formatDate(a.configUpdated) : "-" },
            ]}
          />
        </Container>
        <ChildAlarms names={children_} />
      </SpaceBetween>
    );
  }
  const l = a.log!;
  return (
    <Container header={<Header variant="h2">Details</Header>}>
      <KeyValuePairs
        columns={3}
        items={[
          { label: "Name", value: a.name },
          { label: "Type", value: "Log alarm" },
          { label: "Log groups", value: l.logGroups.join(", ") },
          { label: "Query", value: <Box variant="code"><span style={{ whiteSpace: "pre-wrap" }}>{l.query}</span></Box> },
          { label: "Aggregation", value: <Box variant="code">{l.aggregation}</Box> },
          { label: "Schedule", value: `Every ${l.rateMinutes} minute${l.rateMinutes === 1 ? "" : "s"}, looking back ${l.lookbackMinutes} minute${l.lookbackMinutes === 1 ? "" : "s"}` },
          { label: "Threshold", value: `${COMPARISONS.find((c) => c.value === l.comparison)?.symbol ?? l.comparison} ${l.threshold}` },
          { label: "Query results to alarm", value: `${l.toAlarm} out of ${l.evaluate}` },
          { label: "Missing data treatment", value: MISSING_DATA.find((m) => m.value === l.missing)?.label ?? l.missing },
          { label: "Role", value: l.roleArn },
          ...(l.queryArn ? [{ label: "Scheduled query ARN", value: <Box variant="code" fontSize="body-s">{l.queryArn}</Box> }] : []),
          { label: "Last change", value: a.configUpdated ? formatDate(a.configUpdated) : "-" },
        ]}
      />
    </Container>
  );
}

function ChildAlarms({ names }: { names: string[] }) {
  const { data } = useApi<{ alarms: AlarmSummary[] }>("/api/cloudwatch/alarms");
  const rows = names.map((n) => data?.alarms.find((x) => x.name === n) ?? ({ name: n } as AlarmSummary));
  return (
    <Table
      header={<Header counter={`(${names.length})`}>Alarm rule child alarms</Header>}
      items={rows}
      loading={!data}
      columnDefinitions={[
        { id: "name", header: "Name", cell: (x) => <ConsoleLink href={alarmHref(x.name)}>{x.name}</ConsoleLink> },
        { id: "state", header: "State", cell: (x) => (x.state ? <AlarmStateIndicator state={x.state} /> : "Not found") },
        { id: "type", header: "Type", cell: (x) => (x.type ? TYPE_LABELS[x.type] : "-") },
        { id: "conditions", header: "Conditions", cell: (x) => x.conditions ?? "-" },
      ]}
    />
  );
}

function HistoryTab({ name }: { name: string }) {
  const [type, setType] = useState("");
  const { data, isLoading, mutate } = useApi<{ items: { time: string; type: string; summary: string; data?: string }[] }>(`/api/cloudwatch/alarm/history?${new URLSearchParams({ name, type })}`);
  const [open, setOpen] = useState<{ time: string; type: string; summary: string; data?: string } | null>(null);
  return (
    <>
      <Table
        header={
          <Header counter={data ? `(${data.items.length})` : undefined} actions={<Button iconName="refresh" ariaLabel="Refresh history" onClick={() => mutate()} />}>
            History
          </Header>
        }
        filter={<Select selectedOption={HISTORY_TYPES.find((t) => t.value === type)!} options={HISTORY_TYPES} onChange={({ detail }) => setType(detail.selectedOption.value!)} ariaLabel="History type" />}
        loading={isLoading}
        items={data?.items ?? []}
        columnDefinitions={[
          { id: "time", header: "Date", cell: (h) => formatDate(h.time) },
          { id: "type", header: "Type", cell: (h) => HISTORY_TYPES.find((t) => t.value === h.type)?.label ?? h.type },
          {
            id: "summary",
            header: "Description",
            cell: (h) =>
              h.data ? (
                <Link onFollow={() => setOpen(h)}>{h.summary}</Link>
              ) : (
                h.summary
              ),
          },
        ]}
        empty={<Box textAlign="center" color="inherit">No history.</Box>}
      />
      {open && (
        <Modal visible size="large" header={`${HISTORY_TYPES.find((t) => t.value === open.type)?.label ?? open.type} - ${formatDate(open.time)}`} onDismiss={() => setOpen(null)} footer={<Box float="right"><Button onClick={() => setOpen(null)}>Close</Button></Box>}>
          <SpaceBetween size="s">
            <Box>{open.summary}</Box>
            <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, margin: 0 }}>{pretty(open.data)}</pre>
          </SpaceBetween>
        </Modal>
      )}
    </>
  );
}

function pretty(s?: string) {
  if (!s) return "";
  try {
    return JSON.stringify(JSON.parse(s), null, 2);
  } catch {
    return s;
  }
}

function ParentsTab({ name }: { name: string }) {
  const { data, isLoading } = useApi<{ alarms: AlarmSummary[] }>(`/api/cloudwatch/alarm/parents?name=${encodeURIComponent(name)}`);
  return (
    <Table
      header={<Header counter={data ? `(${data.alarms.length})` : undefined} description="Composite alarms whose rule uses this alarm.">Parent alarms</Header>}
      loading={isLoading}
      items={data?.alarms ?? []}
      columnDefinitions={[
        { id: "name", header: "Name", cell: (x) => <ConsoleLink href={alarmHref(x.name)}>{x.name}</ConsoleLink> },
        { id: "state", header: "State", cell: (x) => <AlarmStateIndicator state={x.state} /> },
        { id: "rule", header: "Alarm rule", cell: (x) => x.conditions },
      ]}
      empty={<Box textAlign="center" color="inherit">No composite alarm uses this alarm.</Box>}
    />
  );
}

export default function AlarmPage() {
  return (
    <Suspense>
      <AlarmDetailsView />
    </Suspense>
  );
}
