"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown, { type ButtonDropdownProps } from "@cloudscape-design/components/button-dropdown";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { METRIC_RANGES, MetricChart, type MetricSeries } from "@/components/dynamodb-table";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import {
  AURORA_CLASSES,
  dbIdentifierError,
  isAuroraEngine,
  rdsTagsError,
  snapshotIdentifierError,
  statusIndicatorOf,
  type DatabaseRow,
  type RdsEvent,
  type TagPair,
} from "@/lib/rds";

// ---------- Navigation & cache helpers ----------

export const clusterHref = (id: string, tab?: string) => `/rds/databases/cluster?id=${encodeURIComponent(id)}${tab ? `&tab=${tab}` : ""}`;
export const instanceHref = (id: string, tab?: string) => `/rds/databases/instance?id=${encodeURIComponent(id)}${tab ? `&tab=${tab}` : ""}`;
export const modifyHref = (kind: "cluster" | "instance", id: string) => `/rds/databases/modify?kind=${kind}&id=${encodeURIComponent(id)}`;
export const queryEditorHref = (clusterId?: string) => (clusterId ? `/rds/query-editor?cluster=${encodeURIComponent(clusterId)}` : "/rds/query-editor");
export const paramGroupHref = (kind: "instance" | "cluster", name: string) =>
  `/rds/parameter-groups/group?kind=${kind}&name=${encodeURIComponent(name)}`;
export const vpcHref = (id: string) => `/vpc/vpcs/vpc?id=${encodeURIComponent(id)}`;
export const sgHref = (id: string) => `/ec2/security-groups/group?id=${encodeURIComponent(id)}`;
export const secretHref = (arnOrName: string) => `/secretsmanager/secret?name=${encodeURIComponent(arnOrName)}`;

type Section = "databases" | "query-editor" | "snapshots" | "subnet-groups" | "parameter-groups" | "events";

const SECTIONS: Record<Section, { text: string; href: string }> = {
  databases: { text: "Databases", href: "/rds/databases" },
  "query-editor": { text: "Query Editor", href: "/rds/query-editor" },
  snapshots: { text: "Snapshots", href: "/rds/snapshots" },
  "subnet-groups": { text: "Subnet groups", href: "/rds/subnet-groups" },
  "parameter-groups": { text: "Parameter groups", href: "/rds/parameter-groups" },
  events: { text: "Events", href: "/rds/events" },
};

export function rdsCrumbs(section?: Section, ...pages: { text: string; href: string }[]) {
  return [{ text: "Aurora and RDS", href: "/rds" }, ...(section ? [SECTIONS[section]] : []), ...pages];
}

export async function refreshRds() {
  await Promise.all([
    invalidate("/api/rds/dashboard"),
    invalidate("/api/rds/databases"),
    invalidate("/api/rds/cluster"),
    invalidate("/api/rds/instance"),
    invalidate("/api/rds/snapshots"),
    invalidate("/api/rds/subnet-groups"),
    invalidate("/api/rds/parameter-groups"),
    invalidate("/api/rds/events"),
    invalidate("/api/rds/query"),
    invalidate("/api/overview"),
  ]);
}

export const copyable = (v?: string | number) =>
  v !== undefined && v !== "" ? (
    <CopyToClipboard variant="inline" textToCopy={String(v)} copySuccessText="Copied" copyErrorText="Couldn't copy" />
  ) : (
    "-"
  );

export function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------- Status ----------

export function RdsStatusIndicator({ status }: { status: string }) {
  const s = statusIndicatorOf(status);
  return <StatusIndicator type={s.type}>{s.label}</StatusIndicator>;
}

// ---------- Database Actions Dropdown & Modals ----------

export function DatabaseActions(props: {
  selected: DatabaseRow | null;
  onDone?: () => void;
  afterDeletePath?: string;
  showQueryButton?: boolean;
}) {
  const router = useRouter();
  const run = useAction();
  const row = props.selected;
  const [snapOpen, setSnapOpen] = useState(false);
  const [readerOpen, setReaderOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const isCluster = row?.kind === "cluster";
  const auroraClusterId = row ? (isCluster ? row.id : row.clusterId) : undefined;
  const isAvailable = row?.status.toLowerCase() === "available";
  const isStopped = row?.status.toLowerCase() === "stopped";
  const canQuery = Boolean(row && auroraClusterId && isAuroraEngine(row.engine));

  async function runStateAction(action: "start" | "stop" | "reboot" | "failover", label: string) {
    if (!row) return;
    const endpoint = isCluster ? `/api/rds/cluster?id=${encodeURIComponent(row.id)}` : `/api/rds/instance?id=${encodeURIComponent(row.id)}`;
    const r = await run(
      () => api(endpoint, { method: "POST", body: JSON.stringify({ action }) }),
      `${label} initiated for ${row.id}.`,
    );
    if (r.ok) {
      await refreshRds();
      props.onDone?.();
    }
  }

  const items: ButtonDropdownProps.Item[] = row
    ? [
        { id: "start", text: "Start", disabled: !isStopped },
        { id: "stop", text: "Stop temporarily", disabled: !isAvailable },
        ...(!isCluster ? [{ id: "reboot", text: "Reboot", disabled: !isAvailable }] : []),
        ...(isCluster ? [{ id: "failover", text: "Failover", disabled: !isAvailable || !row.hasActiveMembers }] : []),
        ...(auroraClusterId ? [{ id: "add-reader", text: "Add reader", disabled: !isAvailable }] : []),
        { id: "snapshot", text: "Take snapshot", disabled: !isAvailable },
        { id: "modify", text: "Modify", disabled: row.status.toLowerCase() === "deleting" },
        {
          id: "delete",
          text: "Delete",
          disabled: row.status.toLowerCase() === "deleting" || Boolean(isCluster && row.hasActiveMembers),
          disabledReason: isCluster && row.hasActiveMembers ? "Delete the DB instances in this cluster first." : undefined,
        },
      ]
    : [];

  return (
    <>
      <SpaceBetween direction="horizontal" size="xs">
        {props.showQueryButton !== false && canQuery && auroraClusterId && (
          <Button onClick={() => router.push(queryEditorHref(auroraClusterId))}>Query in Query Editor</Button>
        )}
        <ButtonDropdown
          disabled={!row}
          expandToViewport
          items={items}
          onItemClick={({ detail }) => {
            if (!row) return;
            if (detail.id === "start") void runStateAction("start", "Start");
            else if (detail.id === "stop") void runStateAction("stop", "Stop");
            else if (detail.id === "reboot") void runStateAction("reboot", "Reboot");
            else if (detail.id === "failover") void runStateAction("failover", "Failover");
            else if (detail.id === "add-reader") setReaderOpen(true);
            else if (detail.id === "snapshot") setSnapOpen(true);
            else if (detail.id === "modify") router.push(modifyHref(row.kind, row.id));
            else if (detail.id === "delete") setDeleteOpen(true);
          }}
        >
          Actions
        </ButtonDropdown>
      </SpaceBetween>

      {snapOpen && row && (
        <TakeSnapshotModal
          kind={row.clusterId ? "cluster" : row.kind}
          sourceId={row.clusterId ?? row.id}
          onDismiss={() => setSnapOpen(false)}
          onDone={() => {
            setSnapOpen(false);
            props.onDone?.();
          }}
        />
      )}

      {readerOpen && auroraClusterId && (
        <AddReaderModal
          clusterId={auroraClusterId}
          onDismiss={() => setReaderOpen(false)}
          onDone={() => {
            setReaderOpen(false);
            props.onDone?.();
          }}
        />
      )}

      {deleteOpen && row && (
        <DeleteDatabaseModal
          row={row}
          afterDeletePath={props.afterDeletePath}
          onDismiss={() => setDeleteOpen(false)}
          onDone={() => {
            setDeleteOpen(false);
            props.onDone?.();
          }}
        />
      )}
    </>
  );
}

export function TakeSnapshotModal(props: {
  kind: "cluster" | "instance";
  sourceId: string;
  onDismiss: () => void;
  onDone?: () => void;
}) {
  const [snapshotId, setSnapshotId] = useState(`${props.sourceId}-snapshot`);
  const problem = snapshotIdentifierError(snapshotId);
  return (
    <FormModal
      title={props.kind === "cluster" ? "Take DB cluster snapshot" : "Take DB snapshot"}
      submitLabel="Take snapshot"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const r = await run(
          () => api("/api/rds/snapshots", { method: "POST", body: JSON.stringify({ action: "create", kind: props.kind, sourceId: props.sourceId, snapshotId }) }),
          `Snapshot ${snapshotId} is being created.`,
          { inlineError: true },
        );
        if (r.ok) {
          await refreshRds();
          props.onDone?.();
        }
        return r;
      }}
    >
      <FormField label={props.kind === "cluster" ? "DB cluster" : "DB instance"}>
        <Input value={props.sourceId} disabled />
      </FormField>
      <FormField label="Snapshot name" description="1 to 63 letters, numbers, or hyphens.">
        <Input value={snapshotId} onChange={({ detail }) => setSnapshotId(detail.value)} />
      </FormField>
    </FormModal>
  );
}

export function AddReaderModal(props: { clusterId: string; onDismiss: () => void; onDone?: () => void }) {
  const [instanceId, setInstanceId] = useState(`${props.clusterId}-reader-1`);
  const [instanceClass, setInstanceClass] = useState("db.serverless");
  const [publiclyAccessible, setPubliclyAccessible] = useState(false);
  const problem = dbIdentifierError(instanceId, "Reader DB instance identifier");
  const classOptions = AURORA_CLASSES.map((c) => ({ value: c.value, label: c.label, description: c.description }));

  return (
    <FormModal
      title={`Add reader to ${props.clusterId}`}
      submitLabel="Add reader"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const r = await run(
          () =>
            api("/api/rds/databases", {
              method: "POST",
              body: JSON.stringify({ action: "add-reader", clusterId: props.clusterId, instanceId, instanceClass, publiclyAccessible }),
            }),
          `Reader instance ${instanceId} is being created.`,
          { inlineError: true },
        );
        if (r.ok) {
          await refreshRds();
          props.onDone?.();
        }
        return r;
      }}
    >
      <FormField label="DB instance identifier">
        <Input value={instanceId} onChange={({ detail }) => setInstanceId(detail.value)} />
      </FormField>
      <FormField label="DB instance class">
        <Select
          selectedOption={classOptions.find((o) => o.value === instanceClass) ?? classOptions[0]}
          options={classOptions}
          onChange={({ detail }) => setInstanceClass(detail.selectedOption.value ?? "db.serverless")}
        />
      </FormField>
      <Checkbox checked={publiclyAccessible} onChange={({ detail }) => setPubliclyAccessible(detail.checked)}>
        Publicly accessible
      </Checkbox>
    </FormModal>
  );
}

export function DeleteDatabaseModal(props: {
  row: DatabaseRow;
  afterDeletePath?: string;
  onDismiss: () => void;
  onDone?: () => void;
}) {
  const router = useRouter();
  const run = useAction();
  const { row } = props;
  const isAuroraMember = row.kind === "instance" && Boolean(row.clusterId);
  const supportsFinalSnapshot = !isAuroraMember;
  const [createFinal, setCreateFinal] = useState(false);
  const [finalSnapId, setFinalSnapId] = useState(`${row.id}-final-snapshot`);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const blockedByProtection = row.deletionProtection;
  const blockedByMembers = row.kind === "cluster" && Boolean(row.hasActiveMembers);
  const snapProblem = supportsFinalSnapshot && createFinal ? snapshotIdentifierError(finalSnapId) : null;
  const canConfirm = !blockedByProtection && !blockedByMembers && !snapProblem && typed === "delete me";

  async function onDelete() {
    setBusy(true);
    setError(null);
    const base = row.kind === "cluster" ? "/api/rds/cluster" : "/api/rds/instance";
    const qs = new URLSearchParams({
      id: row.id,
      skipFinal: String(!supportsFinalSnapshot || !createFinal),
      ...(supportsFinalSnapshot && createFinal ? { finalSnapshotId: finalSnapId } : {}),
    });
    const r = await run(
      () => api(`${base}?${qs.toString()}`, { method: "DELETE" }),
      `${row.kind === "cluster" ? "DB cluster" : "DB instance"} ${row.id} is being deleted.`,
      { inlineError: true, successPath: props.afterDeletePath },
    );
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    await refreshRds();
    props.onDone?.();
    if (props.afterDeletePath) router.push(props.afterDeletePath);
  }

  return (
    <Modal
      visible
      onDismiss={props.onDismiss}
      header={`Delete ${row.id}?`}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={props.onDismiss}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!canConfirm} loading={busy} onClick={onDelete}>
              Delete
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {blockedByProtection && (
          <Alert type="warning" header="Deletion protection is enabled">
            Modify {row.id} and turn off deletion protection before deleting it.
          </Alert>
        )}
        {blockedByMembers && (
          <Alert type="warning" header="Cluster still contains DB instances">
            Delete all DB instances in this cluster before deleting {row.id}.
          </Alert>
        )}
        <Box>
          Deleting {row.kind === "cluster" ? "DB cluster" : "DB instance"} <b>{row.id}</b> permanently removes it from the emulator.
        </Box>
        {supportsFinalSnapshot && !blockedByProtection && !blockedByMembers && (
          <>
            <Checkbox checked={createFinal} onChange={({ detail }) => setCreateFinal(detail.checked)}>
              Create final snapshot?
            </Checkbox>
            {createFinal && (
              <FormField label="Final snapshot name" errorText={snapProblem ?? undefined}>
                <Input value={finalSnapId} onChange={({ detail }) => setFinalSnapId(detail.value)} />
              </FormField>
            )}
          </>
        )}
        {!blockedByProtection && !blockedByMembers && (
          <FormField
            label={
              <>
                To confirm deletion, type <i>delete me</i> into the field.
              </>
            }
          >
            <Input value={typed} placeholder="delete me" onChange={({ detail }) => setTyped(detail.value)} />
          </FormField>
        )}
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}

// ---------- Monitoring, Events & Tags Tabs ----------

export function RdsMetricsTab(props: { kind: "cluster" | "instance"; id: string; isServerless?: boolean }) {
  const [hours, setHours] = useState("1");
  const { data, isLoading, mutate } = useApi<Record<string, MetricSeries[]>>(
    `/api/rds/metrics?kind=${props.kind}&id=${encodeURIComponent(props.id)}&hours=${hours}`,
  );
  const h = Number(hours);
  return (
    <SpaceBetween size="l">
      <Header
        variant="h2"
        description="CloudWatch metrics recorded in the AWS/RDS namespace for this resource."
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
        <MetricChart title="CPU utilization (%)" unit="Percent" series={data?.cpu} hours={h} loading={isLoading} />
        <MetricChart title="Database connections (Count)" unit="Count" series={data?.connections} hours={h} loading={isLoading} />
        <MetricChart title="Freeable memory (Bytes)" unit="Bytes" series={data?.memory} hours={h} loading={isLoading} />
        {props.isServerless ? (
          <MetricChart title="Serverless database capacity (ACU)" unit="ACU" series={data?.serverlessCapacity} hours={h} loading={isLoading} />
        ) : (
          <MetricChart title="Free storage space (Bytes)" unit="Bytes" series={data?.storage} hours={h} loading={isLoading} />
        )}
        <MetricChart title="Read IOPS (Count/Second)" unit="Count/s" series={data?.readIops} hours={h} loading={isLoading} />
        <MetricChart title="Write IOPS (Count/Second)" unit="Count/s" series={data?.writeIops} hours={h} loading={isLoading} />
      </ColumnLayout>
    </SpaceBetween>
  );
}

export function RdsEventsTable(props: { events: RdsEvent[]; loading?: boolean; title?: string; onRefresh?: () => void }) {
  const [filter, setFilter] = useState("");
  const shown = props.events.filter((e) => {
    const q = filter.toLowerCase();
    return !q || [e.sourceId, e.sourceType, e.message, ...e.categories].some((v) => v.toLowerCase().includes(q));
  });
  return (
    <Table
      items={shown}
      loading={props.loading}
      loadingText="Loading events"
      header={
        <Header
          variant="h2"
          counter={`(${shown.length})`}
          actions={props.onRefresh ? <Button iconName="refresh" ariaLabel="Refresh events" onClick={props.onRefresh} /> : undefined}
        >
          {props.title ?? "Recent events"}
        </Header>
      }
      filter={<TextFilter filteringText={filter} filteringPlaceholder="Filter events" onChange={({ detail }) => setFilter(detail.filteringText)} />}
      columnDefinitions={[
        { id: "time", header: "Time", width: 200, cell: (e) => formatDate(e.date) },
        { id: "source", header: "Source", width: 200, cell: (e) => e.sourceId || "-" },
        { id: "type", header: "Source type", width: 150, cell: (e) => e.sourceType || "-" },
        { id: "categories", header: "Categories", width: 160, cell: (e) => e.categories.join(", ") || "-" },
        { id: "message", header: "Message", cell: (e) => e.message },
      ]}
      empty={<Box textAlign="center" color="inherit">No events in the selected time range.</Box>}
    />
  );
}

export function RdsTagsTab(props: { arn: string; tags: TagPair[]; onSaved?: () => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<TagPair[]>(props.tags);
  return (
    <>
      <Table
        items={props.tags}
        header={
          <Header
            variant="h2"
            counter={`(${props.tags.length})`}
            actions={
              <Button
                onClick={() => {
                  setDraft(props.tags.map((t) => ({ ...t })));
                  setEditing(true);
                }}
              >
                Manage tags
              </Button>
            }
          >
            Tags
          </Header>
        }
        columnDefinitions={[
          { id: "key", header: "Key", cell: (t) => t.key },
          { id: "value", header: "Value", cell: (t) => t.value || "-" },
        ]}
        empty={<Box textAlign="center" color="inherit">No tags associated with this resource.</Box>}
      />
      {editing && (
        <FormModal
          title="Manage tags"
          submitLabel="Save"
          size="large"
          problem={rdsTagsError(draft)}
          onDismiss={() => setEditing(false)}
          onSubmit={async (run) => {
            const r = await run(
              () => api("/api/rds/tags", { method: "PUT", body: JSON.stringify({ arn: props.arn, tags: draft }) }),
              "Tags saved.",
              { inlineError: true },
            );
            if (r.ok) {
              setEditing(false);
              await refreshRds();
              props.onSaved?.();
            }
            return r;
          }}
        >
          <S3TagsEditor tags={draft} onChange={setDraft} max={50} />
        </FormModal>
      )}
    </>
  );
}
