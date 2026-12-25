"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import Header from "@cloudscape-design/components/header";
import LineChart from "@cloudscape-design/components/line-chart";
import Modal from "@cloudscape-design/components/modal";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Toggle from "@cloudscape-design/components/toggle";
import ConfirmModal from "@/components/ConfirmModal";
import { keyLabel, OnOff, refreshTable, TableStatus } from "@/components/dynamodb";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { capacityModeLabel, ENCRYPTION_TYPES, PROJECTIONS, sizeLabel, TABLE_CLASSES, type IndexInfo, type TableSettings, type TableSummary } from "@/lib/dynamodb";
import { regionName } from "@/lib/regions";

interface TabProps {
  table: TableSummary;
  settings?: TableSettings;
}

/** Runs one settings change from a tab, then refreshes the table's data. */
export function useChange(name: string) {
  const run = useAction();
  return async (setting: string, value: unknown, success: string) => {
    const done = await run(
      () => api(`/api/dynamodb/tables/${name}/settings`, { method: "PUT", body: JSON.stringify({ setting, value }) }),
      success,
    );
    if (done.ok) await refreshTable(name);
    return done.ok;
  };
}

const capacityText = (units?: number, auto?: { min: number; max: number }) =>
  auto ? `Auto scaling (${auto.min} - ${auto.max} units)` : units ? `${units} units` : "-";

// ---------- Overview ----------

export function OverviewTab({ table, settings }: TabProps) {
  const [counting, setCounting] = useState(false);
  const encryption = ENCRYPTION_TYPES.find((e) => e.value === table.encryption.type)!;
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">General information</Header>}>
        <SpaceBetween size="l">
          <ColumnLayout columns={4} variant="text-grid">
            <Field label="Partition key">{keyLabel(table.partitionKey)}</Field>
            <Field label="Sort key">{keyLabel(table.sortKey)}</Field>
            <Field label="Capacity mode">{capacityModeLabel(table.billingMode)}</Field>
            <Field label="Table status">
              <TableStatus status={table.status} />
            </Field>
            <Field label="Point-in-time recovery (PITR)">
              <OnOff status={settings?.pitr.status} />
            </Field>
            <Field label="Deletion protection">{table.deletionProtection ? <StatusIndicator type="success">On</StatusIndicator> : <StatusIndicator type="stopped">Off</StatusIndicator>}</Field>
            <Field label="Resource-based policy">{settings?.policy ? "Active" : "Not active"}</Field>
            <Field label="Time to Live (TTL)">
              <OnOff status={settings?.ttl.status} />
            </Field>
          </ColumnLayout>
          <ExpandableSection headerText="Additional info">
            <ColumnLayout columns={2} variant="text-grid">
              <Field label="Amazon Resource Name (ARN)">{table.arn}</Field>
              <Field label="Creation date">{formatDate(table.createdAt)}</Field>
              <Field label="Table class">{TABLE_CLASSES.find((c) => c.value === table.tableClass)?.label}</Field>
              <Field label="Encryption type">{encryption.label}</Field>
              <Field label="Latest stream ARN">{table.stream.arn ?? "-"}</Field>
              <Field label="Read/write capacity">
                {table.billingMode === "PAY_PER_REQUEST"
                  ? "On-demand"
                  : `Read: ${capacityText(table.readCapacity, settings?.autoScaling.read)}, write: ${capacityText(table.writeCapacity, settings?.autoScaling.write)}`}
              </Field>
            </ColumnLayout>
          </ExpandableSection>
        </SpaceBetween>
      </Container>
      <Container
        header={
          <Header
            variant="h2"
            description="DynamoDB updates the following information approximately every six hours."
            actions={<Button onClick={() => setCounting(true)}>Get live item count</Button>}
          >
            Items summary
          </Header>
        }
      >
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Item count">{table.itemCount.toLocaleString()}</Field>
          <Field label="Table size">{sizeLabel(table.sizeBytes)}</Field>
          <Field label="Average item size">{table.itemCount ? sizeLabel(Math.round(table.sizeBytes / table.itemCount)) : "0 bytes"}</Field>
        </ColumnLayout>
      </Container>
      {counting && <LiveCountModal name={table.name} onDismiss={() => setCounting(false)} />}
    </SpaceBetween>
  );
}

function LiveCountModal({ name, onDismiss }: { name: string; onDismiss: () => void }) {
  const run = useAction();
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  return (
    <Modal
      visible
      header="Get live item count"
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Close
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                const done = await run(() => api<{ count: number }>(`/api/dynamodb/tables/${name}/count`, { method: "POST" }), undefined, { inlineError: true });
                setBusy(false);
                if (done.ok) setCount(done.value.count);
                else setError(done.error);
              }}
            >
              Start scan
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box>Counting the items scans the whole table, which consumes read capacity.</Box>
        {count !== null && <Field label="Item count">{count.toLocaleString()}</Field>}
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}

// ---------- Indexes ----------

const projectionText = (i: IndexInfo) => (i.projection === "INCLUDE" ? `Include: ${i.nonKeyAttributes.join(", ")}` : PROJECTIONS.find((p) => p.value === i.projection)?.label);

export function IndexesTab({ table }: TabProps) {
  const router = useRouter();
  const change = useChange(table.name);
  const [selected, setSelected] = useState<IndexInfo[]>([]);
  const [deleting, setDeleting] = useState(false);
  const gsis = table.indexes.filter((i) => i.type === "GSI");
  const lsis = table.indexes.filter((i) => i.type === "LSI");
  const provisioned = table.billingMode === "PROVISIONED";
  return (
    <SpaceBetween size="l">
      <Table
        items={gsis}
        trackBy="name"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={`(${gsis.length})`}
            description="Global secondary indexes let you query on attributes other than the table's primary key. You can add or delete them at any time."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!selected.length} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button onClick={() => router.push(`/dynamodb/tables/${table.name}/create-index`)}>Create index</Button>
              </SpaceBetween>
            }
          >
            Global secondary indexes
          </Header>
        }
        columnDefinitions={[
          { id: "name", header: "Name", cell: (i) => i.name },
          {
            id: "status",
            header: "Status",
            cell: (i) => (i.backfilling ? <StatusIndicator type="in-progress">Backfilling</StatusIndicator> : <TableStatus status={i.status} />),
          },
          { id: "pk", header: "Partition key", cell: (i) => keyLabel(i.partitionKey) },
          { id: "sk", header: "Sort key", cell: (i) => keyLabel(i.sortKey) },
          ...(provisioned
            ? [
                { id: "read", header: "Read capacity", cell: (i: IndexInfo) => (i.readCapacity ? `${i.readCapacity} units` : "-") },
                { id: "write", header: "Write capacity", cell: (i: IndexInfo) => (i.writeCapacity ? `${i.writeCapacity} units` : "-") },
              ]
            : []),
          { id: "projection", header: "Projected attributes", cell: projectionText },
          { id: "size", header: "Size", cell: (i) => sizeLabel(i.sizeBytes) },
          { id: "count", header: "Item count", cell: (i) => i.itemCount ?? "-" },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No global indexes</b>
              <Button onClick={() => router.push(`/dynamodb/tables/${table.name}/create-index`)}>Create index</Button>
            </SpaceBetween>
          </Box>
        }
      />
      <Table
        items={lsis}
        header={
          <Header counter={`(${lsis.length})`} description="Local secondary indexes can only be created with the table.">
            Local secondary indexes
          </Header>
        }
        columnDefinitions={[
          { id: "name", header: "Name", cell: (i) => i.name },
          { id: "pk", header: "Partition key", cell: (i) => keyLabel(i.partitionKey) },
          { id: "sk", header: "Sort key", cell: (i) => keyLabel(i.sortKey) },
          { id: "projection", header: "Projected attributes", cell: projectionText },
          { id: "size", header: "Size", cell: (i) => sizeLabel(i.sizeBytes) },
          { id: "count", header: "Item count", cell: (i) => i.itemCount ?? "-" },
        ]}
        empty={<Box textAlign="center" color="inherit">No local indexes</Box>}
      />
      <ConfirmModal
        visible={deleting}
        title={`Delete index ${selected[0]?.name}`}
        confirmLabel="Delete"
        confirmPhrase="confirm"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const ok = await change("deleteIndex", selected[0].name, `The request to delete the "${selected[0].name}" index has been submitted successfully.`);
          if (ok) {
            setDeleting(false);
            setSelected([]);
          }
        }}
      >
        <Box>Queries that use this index will stop working. You can&apos;t undo this action.</Box>
      </ConfirmModal>
    </SpaceBetween>
  );
}

// ---------- Monitor ----------

export interface MetricSeries {
  id: string;
  label: string;
  points: { x: string; y: number }[];
}

export const METRIC_RANGES = [
  { id: "1", text: "1h" },
  { id: "3", text: "3h" },
  { id: "12", text: "12h" },
  { id: "24", text: "1d" },
  { id: "72", text: "3d" },
  { id: "168", text: "1w" },
];

export function MetricChart({ title, unit, series, hours, loading }: { title: string; unit: string; series?: MetricSeries[]; hours: number; loading: boolean }) {
  const end = new Date();
  const start = new Date(end.getTime() - hours * 3600_000);
  const time = (d: Date) =>
    hours <= 24 ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric", hour: "2-digit" });
  return (
    <Container header={<Header variant="h3">{title}</Header>}>
      <LineChart
        statusType={loading ? "loading" : "finished"}
        series={(series ?? []).map((s) => ({ type: "line" as const, title: s.label, data: s.points.map((p) => ({ x: new Date(p.x), y: p.y })) }))}
        xScaleType="time"
        xDomain={[start, end]}
        yTitle={unit}
        height={200}
        hideFilter
        ariaLabel={title}
        i18nStrings={{ xTickFormatter: time, yTickFormatter: (y) => (Math.abs(y) >= 1000 ? `${(y / 1000).toFixed(1)}k` : String(Math.round(y * 100) / 100)) }}
        empty={<Box textAlign="center" color="inherit">No data available</Box>}
      />
    </Container>
  );
}

export function MonitorTab({ table, settings }: TabProps) {
  const [hours, setHours] = useState("3");
  const [managing, setManaging] = useState(false);
  const { data, isLoading, mutate } = useApi<Record<string, MetricSeries[]>>(`/api/dynamodb/tables/${table.name}/metrics?hours=${hours}`);
  const h = Number(hours);
  const insightsOn = settings?.contributorInsights.find((c) => c.index === null)?.status;
  return (
    <SpaceBetween size="l">
      <Container
        header={
          <Header
            variant="h2"
            description="Contributor Insights shows the most accessed and throttled keys in your table or index."
            actions={<Button onClick={() => setManaging(true)}>Manage Contributor Insights</Button>}
          >
            CloudWatch Contributor Insights for DynamoDB
          </Header>
        }
      >
        <ColumnLayout columns={2} variant="text-grid">
          <Field label="Status">
            <OnOff status={insightsOn} />
          </Field>
          <Field label="Indexes with Contributor Insights">
            {settings?.contributorInsights.filter((c) => c.index && (c.status === "ENABLED" || c.status === "ENABLING")).map((c) => c.index).join(", ") || "-"}
          </Field>
        </ColumnLayout>
      </Container>
      <Header
        variant="h2"
        description="Metrics are recorded by the emulator for the calls your table receives."
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <SegmentedControl selectedId={hours} onChange={({ detail }) => setHours(detail.selectedId)} label="Time range" options={METRIC_RANGES} />
            <Button iconName="refresh" ariaLabel="Refresh metrics" onClick={() => mutate()} />
          </SpaceBetween>
        }
      >
        CloudWatch metrics
      </Header>
      <ColumnLayout columns={2}>
        <MetricChart title="Read usage" unit="Capacity units" series={data?.read} hours={h} loading={isLoading} />
        <MetricChart title="Write usage" unit="Capacity units" series={data?.write} hours={h} loading={isLoading} />
        <MetricChart title="Throttled events" unit="Count" series={data?.throttled} hours={h} loading={isLoading} />
        <MetricChart title="Successful request latency" unit="Milliseconds" series={data?.latency} hours={h} loading={isLoading} />
        <MetricChart title="Returned item count" unit="Count" series={data?.returned} hours={h} loading={isLoading} />
      </ColumnLayout>
      {managing && settings && <ContributorInsightsModal table={table} settings={settings} onDismiss={() => setManaging(false)} />}
    </SpaceBetween>
  );
}

function ContributorInsightsModal({ table, settings, onDismiss }: { table: TableSummary; settings: TableSettings; onDismiss: () => void }) {
  const change = useChange(table.name);
  const [values, setValues] = useState(() => settings.contributorInsights.map((c) => ({ index: c.index, enabled: c.status === "ENABLED" || c.status === "ENABLING" })));
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      visible
      header="Manage Contributor Insights settings"
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                const ok = await change("contributorInsights", values, "The Contributor Insights settings were updated successfully.");
                setBusy(false);
                if (ok) onDismiss();
              }}
            >
              Save changes
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {values.map((v, i) => (
          <Toggle key={v.index ?? ""} checked={v.enabled} onChange={({ detail }) => setValues(values.map((x, j) => (j === i ? { ...x, enabled: detail.checked } : x)))}>
            {v.index ? `Index: ${v.index}` : `Table: ${table.name}`}
          </Toggle>
        ))}
      </SpaceBetween>
    </Modal>
  );
}

// ---------- Global tables ----------

export function ReplicasTab({ table }: TabProps) {
  const router = useRouter();
  const change = useChange(table.name);
  const [selected, setSelected] = useState<{ region: string; status: string }[]>([]);
  const [deleting, setDeleting] = useState(false);
  return (
    <>
      <Table
        items={table.replicas}
        trackBy="region"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={`(${table.replicas.length})`}
            description="A global table replicates your table to the Regions you choose. Applications can read and write in any of them."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!selected.length} onClick={() => setDeleting(true)}>
                  Delete replica
                </Button>
                <Button onClick={() => router.push(`/dynamodb/tables/${table.name}/create-replica`)}>Create replica</Button>
              </SpaceBetween>
            }
          >
            Replicas
          </Header>
        }
        columnDefinitions={[
          { id: "region", header: "Region", cell: (r) => `${regionName(r.region)} (${r.region})` },
          { id: "status", header: "Status", cell: (r) => <TableStatus status={r.status} /> },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No replicas</b>
              <Box color="inherit">This table isn&apos;t replicated to other Regions.</Box>
            </SpaceBetween>
          </Box>
        }
      />
      <ConfirmModal
        visible={deleting}
        title={`Delete replica in ${selected[0]?.region}`}
        confirmLabel="Delete"
        confirmPhrase="delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const ok = await change("replica", { region: selected[0].region, action: "Delete" }, `The replica in ${selected[0].region} is being deleted.`);
          if (ok) {
            setDeleting(false);
            setSelected([]);
          }
        }}
      >
        <Box>The replica table in {selected[0]?.region} and its data will be deleted.</Box>
      </ConfirmModal>
    </>
  );
}
