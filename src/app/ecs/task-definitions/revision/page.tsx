"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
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
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import {
  copyable,
  ecsCrumbs,
  EcsStatusIndicator,
  ecsTaskDefFamilyHref,
  ecsTaskDefHref,
  iamRoleHref,
  logGroupHref,
  refreshContainers,
} from "@/components/containers";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { EcsTaskDefinitionDetails } from "@/lib/containers";

export default function TaskDefinitionRevisionPage() {
  return (
    <Suspense>
      <TaskDefinitionRevisionView />
    </Suspense>
  );
}

function TaskDefinitionRevisionView() {
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "containers");
  const run = useAction();

  const { data, error, isLoading, mutate } = useApi<EcsTaskDefinitionDetails>(
    id ? `/api/ecs/task-definition?id=${encodeURIComponent(id)}` : null,
  );
  const [deregistering, setDeregistering] = useState(false);

  const family = data?.family || id.split(":")[0] || "";
  useBreadcrumbs(
    ecsCrumbs(
      "task-definitions",
      ...(family ? [{ text: family, href: ecsTaskDefFamilyHref(family) }] : []),
      { text: id || "Revision", href: ecsTaskDefHref(id) },
    ),
  );

  if (isLoading) return <StatusIndicator type="loading">Loading task definition</StatusIndicator>;
  if (error || !data) {
    return (
      <Alert type="error" header="Couldn't load task definition">
        {error?.message}
      </Alert>
    );
  }

  const td = data;

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button
              variant="primary"
              onClick={() => router.push(`/ecs/task-definitions/create?family=${encodeURIComponent(td.family)}`)}
            >
              Create new revision
            </Button>
            <Button onClick={() => setDeregistering(true)}>Deregister</Button>
          </SpaceBetween>
        }
      >
        {td.family}:{td.revision}
      </Header>

      <Container header={<Header variant="h2">Summary</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="ARN">{copyable(td.arn)}</Field>
          <Field label="Status">
            <EcsStatusIndicator status={td.status} />
          </Field>
          <Field label="CPU / Memory">
            {td.cpu || "-"} / {td.memory || "-"}
          </Field>
          <Field label="Network mode">{td.networkMode}</Field>
          <Field label="Compatibilities">{td.compatibilities.join(", ") || "FARGATE"}</Field>
          <Field label="Execution role">
            {td.executionRoleArn ? <ConsoleLink href={iamRoleHref(td.executionRoleArn)}>{td.executionRoleArn}</ConsoleLink> : "-"}
          </Field>
          <Field label="Task role">
            {td.taskRoleArn ? <ConsoleLink href={iamRoleHref(td.taskRoleArn)}>{td.taskRoleArn}</ConsoleLink> : "None"}
          </Field>
          <Field label="Registered">{formatDate(td.registeredAt)}</Field>
        </ColumnLayout>
      </Container>

      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "containers",
            label: `Containers (${td.containers.length})`,
            content: (
              <Table
                items={td.containers}
                trackBy="name"
                header={<Header variant="h2" counter={`(${td.containers.length})`}>Container definitions</Header>}
                columnDefinitions={[
                  { id: "name", header: "Container name", cell: (c) => c.name },
                  { id: "image", header: "Image URI", cell: (c) => copyable(c.image) },
                  { id: "essential", header: "Essential", cell: (c) => (c.essential ? "Yes" : "No") },
                  {
                    id: "ports",
                    header: "Port mappings",
                    cell: (c) =>
                      c.portMappings.length
                        ? c.portMappings.map((p) => `${p.containerPort}/${p.protocol}`).join(", ")
                        : "-",
                  },
                  {
                    id: "env",
                    header: "Environment",
                    cell: (c) =>
                      c.environment.length ? c.environment.map((e) => `${e.name}=${e.value}`).join(", ") : "-",
                  },
                  {
                    id: "logs",
                    header: "CloudWatch Logs",
                    cell: (c) =>
                      c.logGroup ? <ConsoleLink href={logGroupHref(c.logGroup)}>{c.logGroup}</ConsoleLink> : "-",
                  },
                ]}
              />
            ),
          },
          {
            id: "json",
            label: "JSON",
            content: (
              <Container header={<Header variant="h2">Task definition JSON</Header>}>
                <CodeBlock label={`${td.family}:${td.revision}`} code={td.rawJson} />
              </Container>
            ),
          },
          {
            id: "tags",
            label: `Tags (${td.tags.length})`,
            content: (
              <Table
                items={td.tags}
                trackBy="key"
                header={<Header variant="h2" counter={`(${td.tags.length})`}>Tags</Header>}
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

      {deregistering && (
        <ConfirmModal
          visible
          title={`Deregister ${td.family}:${td.revision}`}
          confirmLabel="Deregister"
          onDismiss={() => setDeregistering(false)}
          onConfirm={async () => {
            const ref = `${td.family}:${td.revision}`;
            const res = await run(
              () => api(`/api/ecs/task-definition?id=${encodeURIComponent(ref)}`, { method: "DELETE" }),
              `Deregistered ${ref}.`,
              { successPath: ecsTaskDefFamilyHref(td.family) },
            );
            if (res.ok) {
              await refreshContainers();
              router.push(ecsTaskDefFamilyHref(td.family));
            }
          }}
        >
          <Box>
            Deregister task definition revision <b>{td.family}:{td.revision}</b>?
          </Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
