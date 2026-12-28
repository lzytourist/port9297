"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import {
  AddReaderModal,
  clusterHref,
  copyable,
  DatabaseActions,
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
import { formatDate } from "@/lib/format";
import {
  canDeleteCluster,
  engineLabel,
  pollRds,
  type DatabaseRow,
  type DbClusterDetails,
  type DbInstanceSummary,
  type RdsEvent,
  type SnapshotSummary,
} from "@/lib/rds";

export default function ClusterDetailPage() {
  return (
    <Suspense>
      <ClusterDetailView />
    </Suspense>
  );
}

function ClusterDetailView() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "connectivity");
  const [addingReader, setAddingReader] = useState(false);
  const [takingSnap, setTakingSnap] = useState(false);

  const { data, error, isLoading, mutate } = useApi<{ cluster: DbClusterDetails; members: DbInstanceSummary[] }>(
    id ? `/api/rds/cluster?id=${encodeURIComponent(id)}` : null,
    {
      refreshInterval: (d) => pollRds(d ? [d.cluster.status, ...d.members.map((m) => m.status)] : []),
    },
  );

  useBreadcrumbs(rdsCrumbs("databases", { text: id || "Cluster", href: clusterHref(id) }));

  if (isLoading) return <StatusIndicator type="loading">Loading DB cluster</StatusIndicator>;
  if (error || !data) {
    return (
      <Alert type="error" header="Couldn't load the DB cluster">
        {error?.message}
      </Alert>
    );
  }

  const { cluster, members } = data;
  const row: DatabaseRow = {
    key: `cluster:${cluster.id}`,
    kind: "cluster",
    id: cluster.id,
    role: "Regional cluster",
    indented: false,
    engine: cluster.engine,
    engineVersion: cluster.engineVersion,
    regionAz: members.length ? [...new Set(members.map((m) => m.az).filter(Boolean))].join(", ") : "-",
    size: cluster.serverlessV2
      ? `Serverless v2 (${cluster.serverlessV2.minCapacity} - ${cluster.serverlessV2.maxCapacity} ACUs)`
      : `${members.length} instance(s)`,
    status: cluster.status,
    vpcId: cluster.vpcId,
    multiAz: cluster.multiAz,
    endpoint: cluster.endpoint,
    port: cluster.port,
    httpEndpointEnabled: cluster.httpEndpointEnabled,
    deletionProtection: cluster.deletionProtection,
    hasActiveMembers: !canDeleteCluster(cluster, members),
  };

  const tabs = [
    {
      id: "connectivity",
      label: "Connectivity & security",
      content: (
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Endpoints</Header>}>
            <Table
              items={[
                ...(cluster.endpoint
                  ? [{ name: cluster.endpoint, type: "Writer instance", status: cluster.status, port: cluster.port }]
                  : []),
                ...(cluster.readerEndpoint
                  ? [{ name: cluster.readerEndpoint, type: "Reader instance", status: cluster.status, port: cluster.port }]
                  : []),
              ]}
              columnDefinitions={[
                { id: "name", header: "Endpoint name", cell: (e) => copyable(e.name) },
                { id: "type", header: "Type", width: 160, cell: (e) => e.type },
                { id: "port", header: "Port", width: 100, cell: (e) => e.port ?? "-" },
                { id: "status", header: "Status", width: 140, cell: (e) => <RdsStatusIndicator status={e.status} /> },
              ]}
              empty={<Box textAlign="center">No endpoints yet.</Box>}
            />
          </Container>
          <Container header={<Header variant="h2">Networking & security</Header>}>
            <ColumnLayout columns={3} variant="text-grid">
              <Field label="VPC">
                {cluster.vpcId ? <ConsoleLink href={vpcHref(cluster.vpcId)}>{cluster.vpcId}</ConsoleLink> : "-"}
              </Field>
              <Field label="Subnet group">{cluster.subnetGroup ?? "-"}</Field>
              <Field label="RDS Data API">
                {cluster.httpEndpointEnabled ? (
                  <StatusIndicator type="success">Enabled</StatusIndicator>
                ) : (
                  <StatusIndicator type="stopped">Disabled</StatusIndicator>
                )}
              </Field>
              <Field label="VPC security groups">
                {cluster.securityGroups.length ? (
                  <SpaceBetween size="xxs">
                    {cluster.securityGroups.map((g) => (
                      <div key={g.id}>
                        <ConsoleLink href={sgHref(g.id)}>{g.id}</ConsoleLink> ({g.status})
                      </div>
                    ))}
                  </SpaceBetween>
                ) : (
                  "-"
                )}
              </Field>
              <Field label="Master user secret">
                {cluster.masterSecretArn ? (
                  <ConsoleLink href={secretHref(cluster.masterSecretArn)}>{cluster.masterSecretArn}</ConsoleLink>
                ) : (
                  "Self managed"
                )}
              </Field>
              <Field label="Encryption">
                {cluster.storageEncrypted ? `Enabled${cluster.kmsKeyId ? ` (${cluster.kmsKeyId})` : ""}` : "Disabled"}
              </Field>
            </ColumnLayout>
          </Container>
        </SpaceBetween>
      ),
    },
    {
      id: "databases",
      label: `Databases (${members.length})`,
      content: (
        <Table
          items={members}
          header={
            <Header
              variant="h2"
              counter={`(${members.length})`}
              actions={
                <Button disabled={cluster.status.toLowerCase() !== "available"} onClick={() => setAddingReader(true)}>
                  Add reader
                </Button>
              }
            >
              Cluster instances
            </Header>
          }
          columnDefinitions={[
            { id: "id", header: "DB identifier", cell: (m) => <ConsoleLink href={instanceHref(m.id)}>{m.id}</ConsoleLink> },
            { id: "role", header: "Role", cell: (m) => (m.isClusterWriter ? "Writer instance" : "Reader instance") },
            { id: "status", header: "Status", cell: (m) => <RdsStatusIndicator status={m.status} /> },
            { id: "class", header: "Size", cell: (m) => m.instanceClass },
            { id: "az", header: "Availability Zone", cell: (m) => m.az ?? "-" },
            { id: "endpoint", header: "Endpoint", cell: (m) => (m.endpoint ? copyable(`${m.endpoint}:${m.port ?? ""}`) : "-") },
          ]}
          empty={<Box textAlign="center">This cluster has no DB instances.</Box>}
        />
      ),
    },
    {
      id: "configuration",
      label: "Configuration",
      content: (
        <Container header={<Header variant="h2">Configuration</Header>}>
          <ColumnLayout columns={3} variant="text-grid">
            <Field label="DB cluster identifier">{cluster.id}</Field>
            <Field label="Engine">{engineLabel(cluster.engine)}</Field>
            <Field label="Engine version">{cluster.engineVersion || "-"}</Field>
            <Field label="DB cluster ARN">{copyable(cluster.arn)}</Field>
            <Field label="Resource ID">{copyable(cluster.resourceId)}</Field>
            <Field label="Database name">{cluster.databaseName || "-"}</Field>
            <Field label="Master username">{cluster.masterUsername || "-"}</Field>
            <Field label="Capacity range">
              {cluster.serverlessV2
                ? `${cluster.serverlessV2.minCapacity} - ${cluster.serverlessV2.maxCapacity} ACUs (Serverless v2)`
                : "Provisioned"}
            </Field>
            <Field label="DB cluster parameter group">
              {cluster.parameterGroup ? (
                <ConsoleLink href={paramGroupHref("cluster", cluster.parameterGroup)}>{cluster.parameterGroup}</ConsoleLink>
              ) : (
                "-"
              )}
            </Field>
            <Field label="Deletion protection">{cluster.deletionProtection ? "Enabled" : "Disabled"}</Field>
            <Field label="Copy tags to snapshots">{cluster.copyTagsToSnapshot ? "Enabled" : "Disabled"}</Field>
            <Field label="Created time">{formatDate(cluster.createdAt)}</Field>
            <Field label="Published CloudWatch logs">{cluster.logExports.length ? cluster.logExports.join(", ") : "-"}</Field>
          </ColumnLayout>
        </Container>
      ),
    },
    {
      id: "monitoring",
      label: "Monitoring",
      content: <RdsMetricsTab kind="cluster" id={cluster.id} isServerless={Boolean(cluster.serverlessV2)} />,
    },
    {
      id: "logs",
      label: "Logs & events",
      content: <ClusterEventsTab cluster={cluster} />,
    },
    {
      id: "backups",
      label: "Maintenance & backups",
      content: <ClusterBackupsTab cluster={cluster} onTakeSnapshot={() => setTakingSnap(true)} />,
    },
    {
      id: "tags",
      label: "Tags",
      content: <RdsTagsTab arn={cluster.arn} tags={cluster.tags} onSaved={() => mutate()} />,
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
        {cluster.id}
      </Header>

      <Container header={<Header variant="h2">Summary</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="Engine">{engineLabel(cluster.engine)}</Field>
          <Field label="Status">
            <RdsStatusIndicator status={cluster.status} />
          </Field>
          <Field label="Role">Regional cluster</Field>
          <Field label="Capacity">{row.size}</Field>
          <Field label="VPC">
            {cluster.vpcId ? <ConsoleLink href={vpcHref(cluster.vpcId)}>{cluster.vpcId}</ConsoleLink> : "-"}
          </Field>
          <Field label="Multi-AZ">{cluster.multiAz ? "Yes" : "No"}</Field>
          <Field label="RDS Data API">{cluster.httpEndpointEnabled ? "Enabled" : "Disabled"}</Field>
          <Field label="Master user secret">
            {cluster.masterSecretArn ? (
              <ConsoleLink href={secretHref(cluster.masterSecretArn)}>View in Secrets Manager</ConsoleLink>
            ) : (
              "Self managed"
            )}
          </Field>
        </ColumnLayout>
      </Container>

      <Tabs
        activeTabId={tabs.some((t) => t.id === tab) ? tab : "connectivity"}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={tabs}
      />

      {addingReader && <AddReaderModal clusterId={cluster.id} onDismiss={() => setAddingReader(false)} onDone={() => mutate()} />}
      {takingSnap && <TakeSnapshotModal kind="cluster" sourceId={cluster.id} onDismiss={() => setTakingSnap(false)} onDone={() => mutate()} />}
    </SpaceBetween>
  );
}

function ClusterEventsTab({ cluster }: { cluster: DbClusterDetails }) {
  const { data, isLoading, mutate } = useApi<{ events: RdsEvent[] }>(
    `/api/rds/events?sourceType=db-cluster&sourceId=${encodeURIComponent(cluster.id)}&duration=1440`,
  );
  return (
    <SpaceBetween size="l">
      {cluster.logExports.length > 0 && (
        <Container header={<Header variant="h2">CloudWatch Logs exports</Header>}>
          <SpaceBetween size="xs">
            {cluster.logExports.map((lt) => {
              const group = `/aws/rds/cluster/${cluster.id}/${lt}`;
              return (
                <div key={lt}>
                  <ConsoleLink href={`/logs/groups`}>{group}</ConsoleLink>
                </div>
              );
            })}
          </SpaceBetween>
        </Container>
      )}
      <RdsEventsTable events={data?.events ?? []} loading={isLoading} onRefresh={() => mutate()} />
    </SpaceBetween>
  );
}

function ClusterBackupsTab({ cluster, onTakeSnapshot }: { cluster: DbClusterDetails; onTakeSnapshot: () => void }) {
  const { data, isLoading } = useApi<{ snapshots: SnapshotSummary[] }>("/api/rds/snapshots", {
    refreshInterval: (d) => pollRds((d?.snapshots ?? []).map((s) => s.status)),
  });
  const snaps = (data?.snapshots ?? []).filter((s) => s.kind === "cluster" && s.sourceId === cluster.id);
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Backup & maintenance</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Backup retention period">{cluster.backupRetentionPeriod} days</Field>
          <Field label="Backup window">{cluster.preferredBackupWindow ?? "-"}</Field>
          <Field label="Maintenance window">{cluster.preferredMaintenanceWindow ?? "-"}</Field>
          <Field label="Earliest restorable time">{formatDate(cluster.earliestRestorableTime)}</Field>
          <Field label="Latest restorable time">{formatDate(cluster.latestRestorableTime)}</Field>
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
              <Button disabled={cluster.status.toLowerCase() !== "available"} onClick={onTakeSnapshot}>
                Take snapshot
              </Button>
            }
          >
            Cluster snapshots
          </Header>
        }
        columnDefinitions={[
          { id: "id", header: "Snapshot", cell: (s) => s.id },
          { id: "type", header: "Type", cell: (s) => s.snapshotType },
          { id: "status", header: "Status", cell: (s) => <RdsStatusIndicator status={s.status} /> },
          { id: "created", header: "Creation time", cell: (s) => formatDate(s.createdAt) },
        ]}
        empty={<Box textAlign="center">No snapshots for this cluster yet.</Box>}
      />
    </SpaceBetween>
  );
}
