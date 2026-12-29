"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import {
  ContainersTagsTab,
  copyable,
  ecsClusterHref,
  ecsCrumbs,
  ecsServiceHref,
  EcsStatusIndicator,
  ecsTaskDefHref,
  refreshContainers,
  RunTaskModal,
} from "@/components/containers";
import { METRIC_RANGES, MetricChart, type MetricSeries } from "@/components/dynamodb-table";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import {
  pollEcs,
  taskDefShort,
  type EcsClusterDetails,
  type EcsServiceSummary,
  type EcsTaskSummary,
} from "@/lib/containers";

export default function EcsClusterDetailPage() {
  return (
    <Suspense>
      <EcsClusterDetailView />
    </Suspense>
  );
}

function EcsClusterDetailView() {
  const router = useRouter();
  const params = useSearchParams();
  const name = params.get("name") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "services");
  const run = useAction();

  const { data, error, isLoading, mutate } = useApi<EcsClusterDetails>(
    name ? `/api/ecs/cluster?name=${encodeURIComponent(name)}` : null,
    {
      refreshInterval: (d) =>
        d
          ? pollEcs([
              d.cluster.status,
              ...d.services.map((s) => (s.runningCount !== s.desiredCount ? "PENDING" : s.status)),
              ...d.tasks.map((t) => t.lastStatus),
            ])
          : 0,
    },
  );

  const [runningTask, setRunningTask] = useState(false);
  const [editingSettings, setEditingSettings] = useState(false);
  const [deletingSvc, setDeletingSvc] = useState<EcsServiceSummary | null>(null);
  const [stoppingTask, setStoppingTask] = useState<EcsTaskSummary | null>(null);
  const [deletingCluster, setDeletingCluster] = useState(false);

  useBreadcrumbs(ecsCrumbs("clusters", { text: data?.cluster.name || name || "Cluster", href: ecsClusterHref(name) }));

  if (isLoading) return <StatusIndicator type="loading">Loading cluster</StatusIndicator>;
  if (error || !data) {
    return (
      <Alert type="error" header="Couldn't load ECS cluster">
        {error?.message}
      </Alert>
    );
  }

  const { cluster, services, tasks } = data;

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button onClick={() => setRunningTask(true)}>Run new task</Button>
            <Button variant="primary" onClick={() => router.push(`/ecs/services/create?cluster=${encodeURIComponent(cluster.name)}`)}>
              Create service
            </Button>
            <Button onClick={() => setDeletingCluster(true)}>Delete cluster</Button>
          </SpaceBetween>
        }
      >
        {cluster.name}
      </Header>

      <Container header={<Header variant="h2">Cluster overview</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="ARN">{copyable(cluster.arn)}</Field>
          <Field label="Status">
            <EcsStatusIndicator status={cluster.status} />
          </Field>
          <Field label="Active services">{cluster.activeServicesCount}</Field>
          <Field label="Tasks (Running / Pending)">
            {cluster.runningTasksCount} / {cluster.pendingTasksCount}
          </Field>
        </ColumnLayout>
      </Container>

      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "services",
            label: `Services (${services.length})`,
            content: (
              <Table
                items={services}
                trackBy="name"
                header={
                  <Header
                    variant="h2"
                    counter={`(${services.length})`}
                    actions={
                      <Button
                        variant="primary"
                        onClick={() => router.push(`/ecs/services/create?cluster=${encodeURIComponent(cluster.name)}`)}
                      >
                        Create
                      </Button>
                    }
                  >
                    Services
                  </Header>
                }
                columnDefinitions={[
                  {
                    id: "name",
                    header: "Service name",
                    cell: (s) => <ConsoleLink href={ecsServiceHref(cluster.name, s.name)}>{s.name}</ConsoleLink>,
                  },
                  { id: "status", header: "Status", cell: (s) => <EcsStatusIndicator status={s.status} /> },
                  {
                    id: "tasks",
                    header: "Running / Desired",
                    cell: (s) => `${s.runningCount} / ${s.desiredCount}${s.pendingCount ? ` (${s.pendingCount} pending)` : ""}`,
                  },
                  {
                    id: "td",
                    header: "Task definition",
                    cell: (s) => (
                      <ConsoleLink href={ecsTaskDefHref(taskDefShort(s.taskDefinition))}>
                        {taskDefShort(s.taskDefinition)}
                      </ConsoleLink>
                    ),
                  },
                  { id: "launch", header: "Launch type", cell: (s) => s.launchType },
                  {
                    id: "actions",
                    header: "Actions",
                    cell: (s) => (
                      <Button variant="inline-link" onClick={() => setDeletingSvc(s)}>
                        Delete
                      </Button>
                    ),
                  },
                ]}
                empty={
                  <Box textAlign="center">
                    <SpaceBetween size="xs">
                      <b>No services in this cluster</b>
                      <Button onClick={() => router.push(`/ecs/services/create?cluster=${encodeURIComponent(cluster.name)}`)}>
                        Create service
                      </Button>
                    </SpaceBetween>
                  </Box>
                }
              />
            ),
          },
          {
            id: "tasks",
            label: `Tasks (${tasks.length})`,
            content: (
              <Table
                items={tasks}
                trackBy="arn"
                header={
                  <Header
                    variant="h2"
                    counter={`(${tasks.length})`}
                    actions={
                      <Button variant="primary" onClick={() => setRunningTask(true)}>
                        Run new task
                      </Button>
                    }
                  >
                    Tasks
                  </Header>
                }
                columnDefinitions={[
                  { id: "id", header: "Task ID", cell: (t) => copyable(t.id) },
                  { id: "status", header: "Last status", cell: (t) => <EcsStatusIndicator status={t.lastStatus} /> },
                  { id: "desired", header: "Desired", cell: (t) => t.desiredStatus },
                  {
                    id: "td",
                    header: "Task definition",
                    cell: (t) => (
                      <ConsoleLink href={ecsTaskDefHref(taskDefShort(t.taskDefinitionArn))}>
                        {taskDefShort(t.taskDefinitionArn)}
                      </ConsoleLink>
                    ),
                  },
                  { id: "ip", header: "Private IP", cell: (t) => copyable(t.privateIp) },
                  { id: "group", header: "Group", cell: (t) => t.group || "-" },
                  { id: "started", header: "Started", cell: (t) => formatDate(t.startedAt) },
                  {
                    id: "actions",
                    header: "Actions",
                    cell: (t) =>
                      t.lastStatus !== "STOPPED" ? (
                        <Button variant="inline-link" onClick={() => setStoppingTask(t)}>
                          Stop
                        </Button>
                      ) : (
                        t.stoppedReason || "Stopped"
                      ),
                  },
                ]}
                empty={<Box textAlign="center">No tasks running or recently stopped in this cluster.</Box>}
              />
            ),
          },
          {
            id: "infra",
            label: "Infrastructure",
            content: (
              <Container
                header={
                  <Header variant="h2" actions={<Button onClick={() => setEditingSettings(true)}>Edit settings</Button>}>
                    Capacity providers &amp; monitoring
                  </Header>
                }
              >
                <ColumnLayout columns={3} variant="text-grid">
                  <Field label="Capacity providers">{cluster.capacityProviders.join(", ") || "FARGATE"}</Field>
                  <Field label="Container Insights">{cluster.containerInsights ? "Enabled" : "Disabled"}</Field>
                  <Field label="Registered container instances">{cluster.registeredContainerInstancesCount}</Field>
                </ColumnLayout>
              </Container>
            ),
          },
          {
            id: "metrics",
            label: "Metrics",
            content: <EcsClusterMetricsTab clusterName={cluster.name} />,
          },
          {
            id: "tags",
            label: `Tags (${cluster.tags.length})`,
            content: (
              <ContainersTagsTab
                endpoint="/api/ecs/cluster"
                name={cluster.name}
                tags={cluster.tags}
                onSaved={() => void mutate()}
              />
            ),
          },
        ]}
      />

      {runningTask && (
        <RunTaskModal
          clusterName={cluster.name}
          onDismiss={() => setRunningTask(false)}
          onDone={() => {
            setRunningTask(false);
            void mutate();
          }}
        />
      )}

      {editingSettings && (
        <EditClusterSettingsModal
          clusterName={cluster.name}
          containerInsights={cluster.containerInsights}
          capacityProviders={cluster.capacityProviders}
          onDismiss={() => setEditingSettings(false)}
          onDone={() => {
            setEditingSettings(false);
            void mutate();
          }}
        />
      )}

      {deletingSvc && (
        <ConfirmModal
          visible
          title={`Delete service ${deletingSvc.name}`}
          confirmLabel="Delete"
          confirmPhrase={deletingSvc.name}
          onDismiss={() => setDeletingSvc(null)}
          onConfirm={async () => {
            const res = await run(
              () =>
                api(
                  `/api/ecs/service?cluster=${encodeURIComponent(cluster.name)}&service=${encodeURIComponent(deletingSvc.name)}`,
                  { method: "DELETE" },
                ),
              `Service ${deletingSvc.name} deleted.`,
            );
            if (res.ok) {
              setDeletingSvc(null);
              await refreshContainers();
              await mutate();
            }
          }}
        >
          <Box>
            Force-delete service <b>{deletingSvc.name}</b> and stop its tasks?
          </Box>
        </ConfirmModal>
      )}

      {stoppingTask && (
        <ConfirmModal
          visible
          title={`Stop task ${stoppingTask.id}`}
          confirmLabel="Stop task"
          onDismiss={() => setStoppingTask(null)}
          onConfirm={async () => {
            const res = await run(
              () =>
                api("/api/ecs/tasks", {
                  method: "POST",
                  body: JSON.stringify({ action: "stop", cluster: cluster.name, task: stoppingTask.arn }),
                }),
              `Stopped task ${stoppingTask.id}.`,
            );
            if (res.ok) {
              setStoppingTask(null);
              await mutate();
            }
          }}
        >
          <Box>Stop running task <b>{stoppingTask.id}</b>?</Box>
        </ConfirmModal>
      )}

      {deletingCluster && (
        <ConfirmModal
          visible
          title={`Delete cluster ${cluster.name}`}
          confirmLabel="Delete"
          confirmPhrase={cluster.name}
          warning={
            services.length > 0 || cluster.runningTasksCount > 0
              ? "Delete active services and stop running tasks first."
              : undefined
          }
          onDismiss={() => setDeletingCluster(false)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/ecs/cluster?name=${encodeURIComponent(cluster.name)}`, { method: "DELETE" }),
              `Cluster ${cluster.name} deleted.`,
              { successPath: "/ecs" },
            );
            if (res.ok) {
              await refreshContainers();
              router.push("/ecs");
            }
          }}
        >
          <Box>
            Permanently delete ECS cluster <b>{cluster.name}</b>?
          </Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

function EcsClusterMetricsTab({ clusterName }: { clusterName: string }) {
  const [hours, setHours] = useState("1");
  const { data, isLoading, mutate } = useApi<Record<string, MetricSeries[]>>(
    `/api/ecs/metrics?cluster=${encodeURIComponent(clusterName)}&hours=${hours}`,
  );
  const h = Number(hours);

  return (
    <SpaceBetween size="l">
      <Header
        variant="h2"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <SegmentedControl
              selectedId={hours}
              onChange={({ detail }) => setHours(detail.selectedId)}
              label="Time range"
              options={METRIC_RANGES}
            />
            <Button iconName="refresh" ariaLabel="Refresh metrics" onClick={() => mutate()} />
          </SpaceBetween>
        }
      >
        Container Insights metrics (ECS/ContainerInsights)
      </Header>

      <ColumnLayout columns={2}>
        <MetricChart title="Task count" unit="Count" series={data?.taskCount} hours={h} loading={isLoading} />
        <MetricChart title="Service count" unit="Count" series={data?.serviceCount} hours={h} loading={isLoading} />
        <MetricChart title="Memory utilized" unit="Megabytes" series={data?.memoryUtilized} hours={h} loading={isLoading} />
        <MetricChart title="Network RX / TX" unit="Bytes" series={data?.networkBytes} hours={h} loading={isLoading} />
      </ColumnLayout>
    </SpaceBetween>
  );
}

function EditClusterSettingsModal(props: {
  clusterName: string;
  containerInsights: boolean;
  capacityProviders: string[];
  onDismiss: () => void;
  onDone: () => void;
}) {
  const [ci, setCi] = useState(props.containerInsights);
  const [fargate, setFargate] = useState(props.capacityProviders.includes("FARGATE") || !props.capacityProviders.length);
  const [fargateSpot, setFargateSpot] = useState(props.capacityProviders.includes("FARGATE_SPOT"));
  const cps = [...(fargate ? ["FARGATE"] : []), ...(fargateSpot ? ["FARGATE_SPOT"] : [])];

  return (
    <FormModal
      title="Edit cluster settings"
      submitLabel="Save changes"
      problem={!cps.length ? "Select at least one capacity provider." : null}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/ecs/cluster", {
              method: "PATCH",
              body: JSON.stringify({
                name: props.clusterName,
                kind: "settings",
                containerInsights: ci,
                capacityProviders: cps,
              }),
            }),
          "Cluster settings updated.",
          { inlineError: true },
        );
        if (res.ok) {
          await refreshContainers();
          props.onDone();
        }
        return res;
      }}
    >
      <Checkbox checked={ci} onChange={({ detail }) => setCi(detail.checked)}>
        Enable Container Insights
      </Checkbox>
      <Checkbox checked={fargate} onChange={({ detail }) => setFargate(detail.checked)}>
        AWS Fargate
      </Checkbox>
      <Checkbox checked={fargateSpot} onChange={({ detail }) => setFargateSpot(detail.checked)}>
        AWS Fargate Spot
      </Checkbox>
    </FormModal>
  );
}
