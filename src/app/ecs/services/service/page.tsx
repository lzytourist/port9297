"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import {
  copyable,
  ecsClusterHref,
  ecsCrumbs,
  ecsServiceHref,
  EcsStatusIndicator,
  ecsTaskDefHref,
  refreshContainers,
} from "@/components/containers";
import { groupHref } from "@/components/ec2";
import { subnetHref, tgHref } from "@/components/elb-asg";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import {
  pollEcs,
  taskDefShort,
  type EcsServiceDetails,
  type EcsTaskDefRevisionItem,
  type EcsTaskSummary,
} from "@/lib/containers";

export default function EcsServiceDetailPage() {
  return (
    <Suspense>
      <EcsServiceDetailView />
    </Suspense>
  );
}

function EcsServiceDetailView() {
  const router = useRouter();
  const params = useSearchParams();
  const cluster = params.get("cluster") ?? "";
  const serviceName = params.get("service") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "deployments");
  const run = useAction();

  const { data, error, isLoading, mutate } = useApi<EcsServiceDetails>(
    cluster && serviceName
      ? `/api/ecs/service?cluster=${encodeURIComponent(cluster)}&service=${encodeURIComponent(serviceName)}`
      : null,
    {
      refreshInterval: (d) =>
        d
          ? d.runningCount !== d.desiredCount
            ? 2000
            : pollEcs([
                d.status,
                ...d.deployments.map((dep) => dep.rolloutState),
                ...d.tasks.map((t) => t.lastStatus),
              ])
          : 0,
    },
  );

  const [updating, setUpdating] = useState(false);
  const [stoppingTask, setStoppingTask] = useState<EcsTaskSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  useBreadcrumbs(
    ecsCrumbs(
      "clusters",
      ...(cluster ? [{ text: cluster, href: ecsClusterHref(cluster) }] : []),
      { text: data?.name || serviceName || "Service", href: ecsServiceHref(cluster, serviceName) },
    ),
  );

  if (isLoading) return <StatusIndicator type="loading">Loading service</StatusIndicator>;
  if (error || !data) {
    return (
      <Alert type="error" header="Couldn't load ECS service">
        {error?.message}
      </Alert>
    );
  }

  const svc = data;

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button variant="primary" onClick={() => setUpdating(true)}>
              Update service
            </Button>
            <Button onClick={() => setDeleting(true)}>Delete service</Button>
          </SpaceBetween>
        }
      >
        {svc.name}
      </Header>

      <Container header={<Header variant="h2">Service overview</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="Status">
            <EcsStatusIndicator status={svc.status} />
          </Field>
          <Field label="Tasks (Running / Desired / Pending)">
            {svc.runningCount} / {svc.desiredCount} / {svc.pendingCount}
          </Field>
          <Field label="Task definition">
            <ConsoleLink href={ecsTaskDefHref(taskDefShort(svc.taskDefinition))}>
              {taskDefShort(svc.taskDefinition)}
            </ConsoleLink>
          </Field>
          <Field label="Launch type">{svc.launchType}</Field>
          <Field label="Cluster">
            <ConsoleLink href={ecsClusterHref(cluster)}>{cluster}</ConsoleLink>
          </Field>
          <Field label="ARN">{copyable(svc.arn)}</Field>
          <Field label="Created">{formatDate(svc.createdAt)}</Field>
        </ColumnLayout>
      </Container>

      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "deployments",
            label: "Deployments & events",
            content: (
              <SpaceBetween size="l">
                <Table
                  items={svc.deployments}
                  trackBy="id"
                  header={<Header variant="h2" counter={`(${svc.deployments.length})`}>Deployments</Header>}
                  columnDefinitions={[
                    { id: "status", header: "Status", cell: (d) => <EcsStatusIndicator status={d.status} /> },
                    {
                      id: "rollout",
                      header: "Rollout state",
                      cell: (d) => (d.rolloutState ? <EcsStatusIndicator status={d.rolloutState} /> : "-"),
                    },
                    {
                      id: "td",
                      header: "Task definition",
                      cell: (d) => (
                        <ConsoleLink href={ecsTaskDefHref(taskDefShort(d.taskDefinition))}>
                          {taskDefShort(d.taskDefinition)}
                        </ConsoleLink>
                      ),
                    },
                    {
                      id: "counts",
                      header: "Running / Desired / Pending",
                      cell: (d) => `${d.runningCount} / ${d.desiredCount} / ${d.pendingCount}`,
                    },
                    { id: "updated", header: "Updated", cell: (d) => formatDate(d.updatedAt ?? d.createdAt) },
                  ]}
                  empty={<Box textAlign="center">No deployments.</Box>}
                />

                <Table
                  items={svc.events}
                  trackBy="id"
                  header={<Header variant="h2" counter={`(${svc.events.length})`}>Service events</Header>}
                  columnDefinitions={[
                    { id: "time", header: "Time", cell: (e) => formatDate(e.createdAt), width: 220 },
                    { id: "msg", header: "Message", cell: (e) => e.message },
                  ]}
                  empty={<Box textAlign="center">No service events yet.</Box>}
                />
              </SpaceBetween>
            ),
          },
          {
            id: "tasks",
            label: `Tasks (${svc.tasks.length})`,
            content: (
              <Table
                items={svc.tasks}
                trackBy="arn"
                header={<Header variant="h2" counter={`(${svc.tasks.length})`}>Service tasks</Header>}
                columnDefinitions={[
                  { id: "id", header: "Task ID", cell: (t) => copyable(t.id) },
                  { id: "status", header: "Last status", cell: (t) => <EcsStatusIndicator status={t.lastStatus} /> },
                  { id: "ip", header: "Private IP", cell: (t) => copyable(t.privateIp) },
                  {
                    id: "td",
                    header: "Task definition",
                    cell: (t) => (
                      <ConsoleLink href={ecsTaskDefHref(taskDefShort(t.taskDefinitionArn))}>
                        {taskDefShort(t.taskDefinitionArn)}
                      </ConsoleLink>
                    ),
                  },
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
                empty={<Box textAlign="center">No tasks currently running for this service.</Box>}
              />
            ),
          },
          {
            id: "network",
            label: "Configuration & networking",
            content: (
              <SpaceBetween size="l">
                <Container header={<Header variant="h2">VPC networking</Header>}>
                  <ColumnLayout columns={3} variant="text-grid">
                    <Field label="Subnets">
                      {svc.subnetIds.length ? (
                        <SpaceBetween direction="horizontal" size="xs">
                          {svc.subnetIds.map((sid) => (
                            <ConsoleLink key={sid} href={subnetHref(sid)}>
                              {sid}
                            </ConsoleLink>
                          ))}
                        </SpaceBetween>
                      ) : (
                        "-"
                      )}
                    </Field>
                    <Field label="Security groups">
                      {svc.securityGroupIds.length ? (
                        <SpaceBetween direction="horizontal" size="xs">
                          {svc.securityGroupIds.map((sg) => (
                            <ConsoleLink key={sg} href={groupHref(sg)}>
                              {sg}
                            </ConsoleLink>
                          ))}
                        </SpaceBetween>
                      ) : (
                        "Default"
                      )}
                    </Field>
                    <Field label="Public IP">{svc.assignPublicIp ? "Enabled" : "Disabled"}</Field>
                  </ColumnLayout>
                </Container>

                <Table
                  items={svc.loadBalancers}
                  trackBy="targetGroupArn"
                  header={<Header variant="h2" counter={`(${svc.loadBalancers.length})`}>Load balancing</Header>}
                  columnDefinitions={[
                    {
                      id: "tg",
                      header: "Target group",
                      cell: (lb) => (
                        <ConsoleLink href={tgHref(lb.targetGroupArn)}>
                          {lb.targetGroupArn.split("/")[1] || lb.targetGroupArn}
                        </ConsoleLink>
                      ),
                    },
                    { id: "container", header: "Container", cell: (lb) => lb.containerName },
                    { id: "port", header: "Port", cell: (lb) => String(lb.containerPort) },
                  ]}
                  empty={<Box textAlign="center">No load balancer target groups attached.</Box>}
                />
              </SpaceBetween>
            ),
          },
          {
            id: "tags",
            label: `Tags (${svc.tags.length})`,
            content: (
              <Table
                items={svc.tags}
                trackBy="key"
                header={<Header variant="h2" counter={`(${svc.tags.length})`}>Tags</Header>}
                columnDefinitions={[
                  { id: "key", header: "Key", cell: (t) => t.key },
                  { id: "value", header: "Value", cell: (t) => t.value || "-" },
                ]}
                empty={<Box textAlign="center">No tags.</Box>}
              />
            ),
          },
        ]}
      />

      {updating && (
        <UpdateServiceModal
          cluster={cluster}
          service={svc}
          onDismiss={() => setUpdating(false)}
          onDone={() => {
            setUpdating(false);
            void mutate();
          }}
        />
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
                  body: JSON.stringify({ action: "stop", cluster, task: stoppingTask.arn }),
                }),
              `Stopped task ${stoppingTask.id}.`,
            );
            if (res.ok) {
              setStoppingTask(null);
              await mutate();
            }
          }}
        >
          <Box>Stop task <b>{stoppingTask.id}</b>? The service scheduler will launch a replacement to maintain desired count.</Box>
        </ConfirmModal>
      )}

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete service ${svc.name}`}
          confirmLabel="Delete"
          confirmPhrase={svc.name}
          onDismiss={() => setDeleting(false)}
          onConfirm={async () => {
            const res = await run(
              () =>
                api(
                  `/api/ecs/service?cluster=${encodeURIComponent(cluster)}&service=${encodeURIComponent(svc.name)}`,
                  { method: "DELETE" },
                ),
              `Service ${svc.name} deleted.`,
              { successPath: ecsClusterHref(cluster) },
            );
            if (res.ok) {
              await refreshContainers();
              router.push(ecsClusterHref(cluster));
            }
          }}
        >
          <Box>Force-delete service <b>{svc.name}</b> and stop all of its tasks?</Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

function UpdateServiceModal(props: {
  cluster: string;
  service: EcsServiceDetails;
  onDismiss: () => void;
  onDone: () => void;
}) {
  const { data: tdData } = useApi<{ revisions: EcsTaskDefRevisionItem[] }>("/api/ecs/task-definitions");
  const currentTd = taskDefShort(props.service.taskDefinition);
  const [taskDef, setTaskDef] = useState(currentTd);
  const [desiredCount, setDesiredCount] = useState(props.service.desiredCount);
  const [forceNewDeployment, setForceNewDeployment] = useState(false);

  const tdOptions = (tdData?.revisions ?? []).map((r) => ({
    value: `${r.family}:${r.revision}`,
    label: `${r.family}:${r.revision}`,
  }));
  const problem =
    !Number.isInteger(desiredCount) || desiredCount < 0 || desiredCount > 100
      ? "Desired tasks must be between 0 and 100."
      : null;

  return (
    <FormModal
      title={`Update service ${props.service.name}`}
      submitLabel="Update"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/ecs/service", {
              method: "PATCH",
              body: JSON.stringify({
                cluster: props.cluster,
                service: props.service.name,
                taskDefinition: taskDef,
                desiredCount,
                forceNewDeployment,
              }),
            }),
          `Updated service ${props.service.name}.`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshContainers();
          props.onDone();
        }
        return res;
      }}
    >
      <FormField label="Task definition revision">
        <Select
          selectedOption={tdOptions.find((o) => o.value === taskDef) ?? { value: taskDef, label: taskDef }}
          options={tdOptions}
          onChange={({ detail }) => setTaskDef(detail.selectedOption.value ?? taskDef)}
        />
      </FormField>
      <FormField label="Desired tasks">
        <Input
          type="number"
          value={String(desiredCount)}
          onChange={({ detail }) => setDesiredCount(Number(detail.value))}
        />
      </FormField>
      <Checkbox checked={forceNewDeployment} onChange={({ detail }) => setForceNewDeployment(detail.checked)}>
        Force new deployment
      </Checkbox>
    </FormModal>
  );
}
