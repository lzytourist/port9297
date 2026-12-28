"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { clusterHref, instanceHref, rdsCrumbs, RdsStatusIndicator, refreshRds } from "@/components/rds";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import {
  AURORA_CLASSES,
  dbIdentifierError,
  engineLabel,
  pollRds,
  RDS_INSTANCE_CLASSES,
  snapshotIdentifierError,
  type DbClusterSummary,
  type DbInstanceSummary,
  type SnapshotSummary,
} from "@/lib/rds";

export default function SnapshotsPage() {
  useBreadcrumbs(rdsCrumbs("snapshots"));
  const run = useAction();
  const [tab, setTab] = useState("manual");
  const { data, isLoading, mutate } = useApi<{ snapshots: SnapshotSummary[] }>("/api/rds/snapshots", {
    refreshInterval: (d) => pollRds((d?.snapshots ?? []).map((s) => s.status)),
  });
  const [taking, setTaking] = useState(false);
  const [restoring, setRestoring] = useState<SnapshotSummary | null>(null);
  const [deleting, setDeleting] = useState<SnapshotSummary | null>(null);

  const all = data?.snapshots ?? [];
  const manual = all.filter((s) => s.snapshotType === "manual");
  const system = all.filter((s) => s.snapshotType !== "manual");

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description="Manage manual and system snapshots for Aurora DB clusters and standalone RDS DB instances."
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button variant="primary" onClick={() => setTaking(true)}>
              Take snapshot
            </Button>
          </SpaceBetween>
        }
      >
        Snapshots
      </Header>

      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "manual",
            label: `Manual (${manual.length})`,
            content: (
              <SnapshotTable
                snapshots={manual}
                loading={isLoading}
                onRestore={setRestoring}
                onDelete={setDeleting}
                canDelete
              />
            ),
          },
          {
            id: "system",
            label: `System (${system.length})`,
            content: (
              <SnapshotTable
                snapshots={system}
                loading={isLoading}
                onRestore={setRestoring}
                onDelete={setDeleting}
                canDelete={false}
              />
            ),
          },
        ]}
      />

      {taking && <TakeAnySnapshotModal onDismiss={() => setTaking(false)} onDone={() => mutate()} />}
      {restoring && <RestoreSnapshotModal snapshot={restoring} onDismiss={() => setRestoring(null)} />}
      {deleting && (
        <ConfirmModal
          visible
          title={`Delete snapshot ${deleting.id}`}
          confirmLabel="Delete"
          confirmPhrase={deleting.id}
          onDismiss={() => setDeleting(null)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/rds/snapshots?kind=${deleting.kind}&id=${encodeURIComponent(deleting.id)}`, { method: "DELETE" }),
              `Snapshot ${deleting.id} deleted.`,
            );
            if (res.ok) {
              setDeleting(null);
              await refreshRds();
            }
          }}
        >
          <Box>Permanently delete manual {deleting.kind === "cluster" ? "DB cluster snapshot" : "DB snapshot"} <b>{deleting.id}</b>?</Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

function SnapshotTable(props: {
  snapshots: SnapshotSummary[];
  loading: boolean;
  canDelete: boolean;
  onRestore: (s: SnapshotSummary) => void;
  onDelete: (s: SnapshotSummary) => void;
}) {
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(props.snapshots, {
    filtering: {
      filteringFunction: (s, text) => {
        const q = text.toLowerCase();
        return [s.id, s.sourceId, s.engine, engineLabel(s.engine), s.status, s.kind].some((v) => v.toLowerCase().includes(q));
      },
      empty: <Box textAlign="center">No snapshots in this view.</Box>,
      noMatch: <Box textAlign="center">No matching snapshots.</Box>,
    },
    pagination: { pageSize: 25 },
    selection: { trackBy: "key" },
  });
  const selected = collectionProps.selectedItems?.[0] ?? null;

  return (
    <Table
      {...collectionProps}
      items={items}
      loading={props.loading}
      selectionType="single"
      trackBy="key"
      header={
        <Header
          counter={`(${props.snapshots.length})`}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button disabled={!selected || selected.status.toLowerCase() !== "available"} onClick={() => selected && props.onRestore(selected)}>
                Restore snapshot
              </Button>
              {props.canDelete && (
                <Button disabled={!selected || selected.status.toLowerCase() !== "available"} onClick={() => selected && props.onDelete(selected)}>
                  Delete snapshot
                </Button>
              )}
            </SpaceBetween>
          }
        >
          {props.canDelete ? "Manual snapshots" : "System snapshots"}
        </Header>
      }
      filter={<TextFilter {...filterProps} filteringPlaceholder="Filter snapshots" countText={`${filteredItemsCount} matches`} />}
      pagination={<Pagination {...paginationProps} />}
      columnDefinitions={[
        { id: "id", header: "Snapshot", cell: (s) => s.id },
        { id: "kind", header: "Type", cell: (s) => (s.kind === "cluster" ? "Cluster snapshot" : "Instance snapshot") },
        {
          id: "source",
          header: "DB / Cluster",
          cell: (s) =>
            s.sourceId ? (
              <ConsoleLink href={s.kind === "cluster" ? clusterHref(s.sourceId) : instanceHref(s.sourceId)}>{s.sourceId}</ConsoleLink>
            ) : (
              "-"
            ),
        },
        { id: "status", header: "Status", cell: (s) => <RdsStatusIndicator status={s.status} /> },
        { id: "engine", header: "Engine", cell: (s) => `${engineLabel(s.engine)}${s.engineVersion ? ` (${s.engineVersion})` : ""}` },
        { id: "progress", header: "Progress", cell: (s) => (s.percentProgress !== undefined ? `${s.percentProgress}%` : "-") },
        { id: "encrypted", header: "Encrypted", cell: (s) => (s.encrypted ? "Yes" : "No") },
        { id: "created", header: "Snapshot creation time", cell: (s) => formatDate(s.createdAt) },
      ]}
    />
  );
}

function TakeAnySnapshotModal(props: { onDismiss: () => void; onDone: () => void }) {
  const { data } = useApi<{ clusters: DbClusterSummary[]; instances: DbInstanceSummary[] }>("/api/rds/databases");
  const targets = [
    ...(data?.clusters ?? []).map((c) => ({ value: `cluster:${c.id}`, label: `${c.id} (Aurora cluster)`, kind: "cluster" as const, id: c.id })),
    ...(data?.instances ?? [])
      .filter((i) => !i.clusterId)
      .map((i) => ({ value: `instance:${i.id}`, label: `${i.id} (DB instance)`, kind: "instance" as const, id: i.id })),
  ];
  const [selectedVal, setSelectedVal] = useState("");
  const chosen = targets.find((t) => t.value === selectedVal) ?? targets[0] ?? null;
  const [snapshotId, setSnapshotId] = useState("");
  const problem = !chosen ? "Create a database first." : snapshotIdentifierError(snapshotId);

  return (
    <FormModal
      title="Take snapshot"
      submitLabel="Take snapshot"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        if (!chosen) return { ok: false };
        const res = await run(
          () =>
            api("/api/rds/snapshots", {
              method: "POST",
              body: JSON.stringify({ action: "create", kind: chosen.kind, sourceId: chosen.id, snapshotId }),
            }),
          `Snapshot ${snapshotId} is being created.`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshRds();
          props.onDone();
          props.onDismiss();
        }
        return res;
      }}
    >
      <FormField label="DB instance or cluster">
        <Select
          selectedOption={chosen ? { value: chosen.value, label: chosen.label } : null}
          options={targets.map((t) => ({ value: t.value, label: t.label }))}
          placeholder="Select a database"
          empty="No databases available"
          onChange={({ detail }) => {
            const val = detail.selectedOption.value ?? "";
            setSelectedVal(val);
            const t = targets.find((x) => x.value === val);
            if (t && !snapshotId) setSnapshotId(`${t.id}-snap-${Date.now().toString().slice(-4)}`);
          }}
        />
      </FormField>
      <FormField label="Snapshot name">
        <Input value={snapshotId} placeholder="my-snapshot-1" onChange={({ detail }) => setSnapshotId(detail.value)} />
      </FormField>
    </FormModal>
  );
}

function RestoreSnapshotModal(props: { snapshot: SnapshotSummary; onDismiss: () => void }) {
  const router = useRouter();
  const { snapshot } = props;
  const isCluster = snapshot.kind === "cluster";
  const [targetId, setTargetId] = useState(`${snapshot.sourceId || snapshot.id}-restored`);
  const classOptions = (isCluster ? AURORA_CLASSES : RDS_INSTANCE_CLASSES).map((c) => ({
    value: c.value,
    label: c.label,
    description: c.description,
  }));
  const [instanceClass, setInstanceClass] = useState(isCluster ? "db.serverless" : "db.t3.micro");
  const [publiclyAccessible, setPubliclyAccessible] = useState(false);
  const [enableDataApi, setEnableDataApi] = useState(isCluster);
  const problem = dbIdentifierError(targetId, isCluster ? "DB cluster identifier" : "DB instance identifier");

  return (
    <FormModal
      title={`Restore ${snapshot.id}`}
      submitLabel="Restore DB"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const dest = isCluster ? clusterHref(targetId) : instanceHref(targetId);
        const res = await run(
          () =>
            api<{ kind: "cluster" | "instance"; id: string }>("/api/rds/snapshots", {
              method: "POST",
              body: JSON.stringify({
                action: "restore",
                kind: snapshot.kind,
                snapshotId: snapshot.id,
                targetId,
                instanceClass,
                publiclyAccessible,
                enableDataApi,
              }),
            }),
          `Restoring ${targetId} from snapshot ${snapshot.id}.`,
          { inlineError: true, successPath: dest },
        );
        if (res.ok) {
          await refreshRds();
          props.onDismiss();
          router.push(dest);
        }
        return res;
      }}
    >
      <FormField label={isCluster ? "Restored DB cluster identifier" : "Restored DB instance identifier"}>
        <Input value={targetId} onChange={({ detail }) => setTargetId(detail.value)} />
      </FormField>
      <FormField label={isCluster ? "Writer DB instance class" : "DB instance class"}>
        <Select
          selectedOption={classOptions.find((o) => o.value === instanceClass) ?? classOptions[0]}
          options={classOptions}
          onChange={({ detail }) => setInstanceClass(detail.selectedOption.value ?? instanceClass)}
        />
      </FormField>
      <Checkbox checked={publiclyAccessible} onChange={({ detail }) => setPubliclyAccessible(detail.checked)}>
        Publicly accessible
      </Checkbox>
      {isCluster && (
        <Checkbox checked={enableDataApi} onChange={({ detail }) => setEnableDataApi(detail.checked)}>
          Enable RDS Data API
        </Checkbox>
      )}
    </FormModal>
  );
}
