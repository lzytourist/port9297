"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import Modal from "@cloudscape-design/components/modal";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import {
  clusterHref,
  copyable,
  DatabaseActions,
  downloadText,
  instanceHref,
  paramGroupHref,
  rdsCrumbs,
  RdsEventsTable,
  RdsMetricsTab,
  RdsStatusIndicator,
  RdsTagsTab,
  secretHref,
  sgHref,
  TakeSnapshotModal,
  vpcHref,
} from "@/components/rds";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import { formatBytes, formatDate } from "@/lib/format";
import {
  engineLabel,
  pollRds,
  type DatabaseRow,
  type DbInstanceDetails,
  type DbLogFile,
  type RdsEvent,
  type SnapshotSummary,
} from "@/lib/rds";

export default function InstanceDetailPage() {
  return (
    <Suspense>
      <InstanceDetailView />
    </Suspense>
  );
}

function InstanceDetailView() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "connectivity");
  const [takingSnap, setTakingSnap] = useState(false);

  const { data: inst, error, isLoading, mutate } = useApi<DbInstanceDetails>(
    id ? `/api/rds/instance?id=${encodeURIComponent(id)}` : null,
    { refreshInterval: (d) => pollRds(d ? [d.status] : []) },
  );

  useBreadcrumbs(rdsCrumbs("databases", { text: id || "Instance", href: instanceHref(id) }));

  if (isLoading) return <StatusIndicator type="loading">Loading DB instance</StatusIndicator>;
  if (error || !inst) {
    return (
      <Alert type="error" header="Couldn't load the DB instance">
        {error?.message}
      </Alert>
    );
  }

  const role: DatabaseRow["role"] = inst.clusterId
    ? inst.isClusterWriter
      ? "Writer instance"
      : "Reader instance"
    : "Instance";

  const row: DatabaseRow = {
    key: `instance:${inst.id}`,
    kind: "instance",
    id: inst.id,
    role,
    clusterId: inst.clusterId,
    indented: Boolean(inst.clusterId),
    engine: inst.engine,
    engineVersion: inst.engineVersion,
    regionAz: inst.az ?? "-",
    size: inst.instanceClass,
    status: inst.status,
    vpcId: inst.vpcId,
    multiAz: inst.multiAz,
    endpoint: inst.endpoint,
    port: inst.port,
    deletionProtection: inst.deletionProtection,
  };

  const tabs = [
    {
      id: "connectivity",
      label: "Connectivity & security",
      content: (
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Endpoint & port</Header>}>
            <ColumnLayout columns={3} variant="text-grid">
              <Field label="Endpoint">{copyable(inst.endpoint)}</Field>
              <Field label="Port">{copyable(inst.port)}</Field>
              <Field label="Publicly accessible">{inst.publiclyAccessible ? "Yes" : "No"}</Field>
            </ColumnLayout>
          </Container>
          <Container header={<Header variant="h2">Networking & security</Header>}>
            <ColumnLayout columns={3} variant="text-grid">
              <Field label="VPC">
                {inst.vpcId ? <ConsoleLink href={vpcHref(inst.vpcId)}>{inst.vpcId}</ConsoleLink> : "-"}
              </Field>
              <Field label="Subnet group">{inst.subnetGroup ?? "-"}</Field>
              <Field label="Availability Zone">{inst.az ?? "-"}</Field>
              <Field label="Subnets">
                {inst.subnets.length ? inst.subnets.map((s) => `${s.id} (${s.az})`).join(", ") : "-"}
              </Field>
              <Field label="VPC security groups">
                {inst.securityGroups.length ? (
                  <SpaceBetween size="xxs">
                    {inst.securityGroups.map((g) => (
                      <div key={g.id}>
                        <ConsoleLink href={sgHref(g.id)}>{g.id}</ConsoleLink> ({g.status})
                      </div>
                    ))}
                  </SpaceBetween>
                ) : (
                  "-"
                )}
              </Field>
              <Field label="Certificate authority">{inst.caIdentifier || "-"}</Field>
            </ColumnLayout>
          </Container>
        </SpaceBetween>
      ),
    },
    {
      id: "monitoring",
      label: "Monitoring",
      content: <RdsMetricsTab kind="instance" id={inst.id} isServerless={inst.instanceClass === "db.serverless"} />,
    },
    {
      id: "logs",
      label: "Logs & events",
      content: <InstanceLogsAndEventsTab inst={inst} />,
    },
    {
      id: "configuration",
      label: "Configuration",
      content: (
        <Container header={<Header variant="h2">Configuration</Header>}>
          <ColumnLayout columns={3} variant="text-grid">
            <Field label="DB instance ID">{inst.id}</Field>
            <Field label="Engine">{engineLabel(inst.engine)}</Field>
            <Field label="Engine version">{inst.engineVersion || "-"}</Field>
            <Field label="DB instance ARN">{copyable(inst.arn)}</Field>
            <Field label="Resource ID">{copyable(inst.resourceId)}</Field>
            <Field label="Instance class">{inst.instanceClass}</Field>
            <Field label="DB name">{inst.databaseName || "-"}</Field>
            <Field label="Master username">{inst.masterUsername || "-"}</Field>
            <Field label="Master user secret">
              {inst.masterSecretArn ? (
                <ConsoleLink href={secretHref(inst.masterSecretArn)}>View in Secrets Manager</ConsoleLink>
              ) : (
                "Self managed"
              )}
            </Field>
            <Field label="Storage type">{inst.storageType ?? "-"}</Field>
            <Field label="Storage">{inst.allocatedStorage ? `${inst.allocatedStorage} GiB` : "-"}</Field>
            <Field label="Maximum storage threshold">{inst.maxAllocatedStorage ? `${inst.maxAllocatedStorage} GiB` : "Disabled"}</Field>
            <Field label="Parameter groups">
              {inst.parameterGroups.length ? (
                <SpaceBetween size="xxs">
                  {inst.parameterGroups.map((p) => (
                    <div key={p.name}>
                      <ConsoleLink href={paramGroupHref("instance", p.name)}>{p.name}</ConsoleLink> ({p.status})
                    </div>
                  ))}
                </SpaceBetween>
              ) : (
                "-"
              )}
            </Field>
            <Field label="Encryption">{inst.storageEncrypted ? `Enabled${inst.kmsKeyId ? ` (${inst.kmsKeyId})` : ""}` : "Disabled"}</Field>
            <Field label="Multi-AZ">{inst.multiAz ? "Yes" : "No"}</Field>
            <Field label="Deletion protection">{inst.deletionProtection ? "Enabled" : "Disabled"}</Field>
            <Field label="Auto minor version upgrade">{inst.autoMinorVersionUpgrade ? "Enabled" : "Disabled"}</Field>
            <Field label="License model">{inst.licenseModel ?? "-"}</Field>
            <Field label="Created time">{formatDate(inst.createdAt)}</Field>
            <Field label="Published CloudWatch logs">{inst.logExports.length ? inst.logExports.join(", ") : "-"}</Field>
          </ColumnLayout>
        </Container>
      ),
    },
    {
      id: "backups",
      label: "Maintenance & backups",
      content: <InstanceBackupsTab inst={inst} onTakeSnapshot={() => setTakingSnap(true)} />,
    },
    {
      id: "tags",
      label: "Tags",
      content: <RdsTagsTab arn={inst.arn} tags={inst.tags} onSaved={() => mutate()} />,
    },
  ];

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <DatabaseActions selected={row} afterDeletePath="/rds/databases" onDone={() => mutate()} />
          </SpaceBetween>
        }
      >
        {inst.id}
      </Header>

      <Container header={<Header variant="h2">Summary</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="Engine">{engineLabel(inst.engine)}</Field>
          <Field label="Status">
            <RdsStatusIndicator status={inst.status} />
          </Field>
          <Field label="Role">{role}</Field>
          <Field label="Class">{inst.instanceClass}</Field>
          <Field label="Availability Zone">{inst.az ?? "-"}</Field>
          <Field label="VPC">
            {inst.vpcId ? <ConsoleLink href={vpcHref(inst.vpcId)}>{inst.vpcId}</ConsoleLink> : "-"}
          </Field>
          <Field label="DB cluster">
            {inst.clusterId ? <ConsoleLink href={clusterHref(inst.clusterId)}>{inst.clusterId}</ConsoleLink> : "Standalone"}
          </Field>
          <Field label="Endpoint">{inst.endpoint ? copyable(`${inst.endpoint}:${inst.port ?? ""}`) : "-"}</Field>
        </ColumnLayout>
      </Container>

      <Tabs
        activeTabId={tabs.some((t) => t.id === tab) ? tab : "connectivity"}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={tabs}
      />

      {takingSnap && (
        <TakeSnapshotModal
          kind={inst.clusterId ? "cluster" : "instance"}
          sourceId={inst.clusterId ?? inst.id}
          onDismiss={() => setTakingSnap(false)}
          onDone={() => mutate()}
        />
      )}
    </SpaceBetween>
  );
}

function InstanceLogsAndEventsTab({ inst }: { inst: DbInstanceDetails }) {
  const run = useAction();
  const { data: eventsData, isLoading: eventsLoading, mutate: mutateEvents } = useApi<{ events: RdsEvent[] }>(
    `/api/rds/events?sourceType=db-instance&sourceId=${encodeURIComponent(inst.id)}&duration=1440`,
  );
  const { data: logsData, isLoading: logsLoading, mutate: mutateLogs } = useApi<{ files: DbLogFile[] }>(
    `/api/rds/logs?id=${encodeURIComponent(inst.id)}`,
  );
  const [selected, setSelected] = useState<DbLogFile[]>([]);
  const [viewer, setViewer] = useState<{ name: string; content: string } | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);

  async function openLog(file: DbLogFile, download: boolean) {
    setLoadingFile(true);
    const res = await run(() =>
      api<{ logFileName: string; content: string }>(
        `/api/rds/logs?id=${encodeURIComponent(inst.id)}&file=${encodeURIComponent(file.name)}`,
      ),
    );
    setLoadingFile(false);
    if (!res.ok) return;
    if (download) {
      downloadText(file.name.replace(/\//g, "_"), res.value.content);
    } else {
      setViewer({ name: res.value.logFileName, content: res.value.content });
    }
  }

  return (
    <SpaceBetween size="l">
      <Table
        items={logsData?.files ?? []}
        loading={logsLoading}
        trackBy="name"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            variant="h2"
            counter={`(${logsData?.files.length ?? 0})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh logs" onClick={() => mutateLogs()} />
                <Button disabled={!selected.length} loading={loadingFile} onClick={() => selected[0] && openLog(selected[0], false)}>
                  View
                </Button>
                <Button disabled={!selected.length} loading={loadingFile} onClick={() => selected[0] && openLog(selected[0], true)}>
                  Download
                </Button>
              </SpaceBetween>
            }
          >
            Logs
          </Header>
        }
        columnDefinitions={[
          { id: "name", header: "Log name", cell: (f) => f.name },
          { id: "lastWritten", header: "Last written", cell: (f) => formatDate(f.lastWritten) },
          { id: "size", header: "Size", cell: (f) => formatBytes(f.size) },
        ]}
        empty={<Box textAlign="center">No DB log files available for this instance.</Box>}
      />

      <RdsEventsTable events={eventsData?.events ?? []} loading={eventsLoading} onRefresh={() => mutateEvents()} />

      {viewer && (
        <Modal
          visible
          size="large"
          header={viewer.name}
          onDismiss={() => setViewer(null)}
          footer={
            <Box float="right">
              <SpaceBetween direction="horizontal" size="xs">
                <Button onClick={() => downloadText(viewer.name.replace(/\//g, "_"), viewer.content)}>Download</Button>
                <Button variant="primary" onClick={() => setViewer(null)}>
                  Close
                </Button>
              </SpaceBetween>
            </Box>
          }
        >
          <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12, maxHeight: 420, overflow: "auto" }}>
            {viewer.content || "(empty log file)"}
          </pre>
        </Modal>
      )}
    </SpaceBetween>
  );
}

function InstanceBackupsTab({ inst, onTakeSnapshot }: { inst: DbInstanceDetails; onTakeSnapshot: () => void }) {
  const { data, isLoading } = useApi<{ snapshots: SnapshotSummary[] }>("/api/rds/snapshots", {
    refreshInterval: (d) => pollRds((d?.snapshots ?? []).map((s) => s.status)),
  });
  const targetKind = inst.clusterId ? "cluster" : "instance";
  const targetId = inst.clusterId ?? inst.id;
  const snaps = (data?.snapshots ?? []).filter((s) => s.kind === targetKind && s.sourceId === targetId);
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Backup & maintenance</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Backup retention period">{inst.backupRetentionPeriod} days</Field>
          <Field label="Backup window">{inst.preferredBackupWindow ?? "-"}</Field>
          <Field label="Maintenance window">{inst.preferredMaintenanceWindow ?? "-"}</Field>
        </ColumnLayout>
      </Container>
      <Table
        items={snaps}
        loading={isLoading}
        header={
          <Header
            variant="h2"
            counter={`(${snaps.length})`}
            actions={
              <Button disabled={inst.status.toLowerCase() !== "available"} onClick={onTakeSnapshot}>
                Take snapshot
              </Button>
            }
          >
            {inst.clusterId ? `Cluster snapshots (${inst.clusterId})` : "DB snapshots"}
          </Header>
        }
        columnDefinitions={[
          { id: "id", header: "Snapshot", cell: (s) => s.id },
          { id: "type", header: "Type", cell: (s) => s.snapshotType },
          { id: "status", header: "Status", cell: (s) => <RdsStatusIndicator status={s.status} /> },
          { id: "created", header: "Creation time", cell: (s) => formatDate(s.createdAt) },
        ]}
        empty={<Box textAlign="center">No snapshots yet.</Box>}
      />
    </SpaceBetween>
  );
}
