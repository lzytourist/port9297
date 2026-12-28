"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Badge from "@cloudscape-design/components/badge";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import {
  cfnCrumbs,
  CfnStatusIndicator,
  changeSetHref,
  copyable,
  refreshCfn,
  stackHref,
} from "@/components/cloudformation";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { pollCfn, stackNameFromId, type ChangeSetDetails } from "@/lib/cloudformation";

export default function ChangeSetDetailPage() {
  return (
    <Suspense>
      <ChangeSetDetailView />
    </Suspense>
  );
}

function actionColor(action: string): "green" | "blue" | "red" | "grey" {
  if (action === "Add") return "green";
  if (action === "Modify") return "blue";
  if (action === "Remove") return "red";
  return "grey";
}

function ChangeSetDetailView() {
  const router = useRouter();
  const params = useSearchParams();
  const stackId = params.get("stackId") ?? "";
  const name = params.get("name") ?? "";
  const run = useAction();

  const [executing, setExecuting] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const { data: cs, error, isLoading, mutate } = useApi<ChangeSetDetails>(
    stackId && name
      ? `/api/cloudformation/change-sets?stackId=${encodeURIComponent(stackId)}&name=${encodeURIComponent(name)}`
      : null,
    { refreshInterval: (d) => pollCfn(d ? [d.status] : []) },
  );

  const stackName = cs?.stackName ?? stackNameFromId(stackId);
  useBreadcrumbs(
    cfnCrumbs(
      "stacks",
      { text: stackName || "Stack", href: stackHref(stackId, "change-sets") },
      { text: cs?.name || "Change set", href: changeSetHref(stackId, name) },
    ),
  );

  if (isLoading) return <StatusIndicator type="loading">Loading change set</StatusIndicator>;
  if (error || !cs) {
    return (
      <Alert type="error" header="Couldn't load change set">
        {error?.message}
      </Alert>
    );
  }

  async function onExecute() {
    if (!cs) return;
    setExecuting(true);
    const dest = stackHref(cs.stackId, "events");
    const res = await run(
      () =>
        api("/api/cloudformation/change-sets", {
          method: "POST",
          body: JSON.stringify({ action: "execute", stackId: cs.stackId, name: cs.id }),
        }),
      `Executing change set ${cs.name}.`,
      { successPath: dest },
    );
    setExecuting(false);
    if (res.ok) {
      await refreshCfn();
      router.push(dest);
    }
  }

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description={cs.description}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button onClick={() => setDeleting(true)}>Delete</Button>
            <Button
              variant="primary"
              disabled={cs.executionStatus !== "AVAILABLE"}
              loading={executing}
              onClick={() => void onExecute()}
            >
              Execute change set
            </Button>
          </SpaceBetween>
        }
      >
        {cs.name}
      </Header>

      <Container header={<Header variant="h2">Change set details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Change set ID">{copyable(cs.id)}</Field>
          <Field label="Stack">
            <ConsoleLink href={stackHref(cs.stackId)}>{cs.stackName}</ConsoleLink>
          </Field>
          <Field label="Created time">{formatDate(cs.createdAt)}</Field>
          <Field label="Status">
            <CfnStatusIndicator status={cs.status} />
          </Field>
          <Field label="Execution status">
            <CfnStatusIndicator status={cs.executionStatus} />
          </Field>
          <Field label="Status reason">{cs.statusReason || "-"}</Field>
        </ColumnLayout>
      </Container>

      <Tabs
        tabs={[
          {
            id: "changes",
            label: `Changes (${cs.changes.length})`,
            content: (
              <Table
                items={cs.changes}
                trackBy="logicalId"
                header={<Header variant="h2" counter={`(${cs.changes.length})`}>Resource changes</Header>}
                columnDefinitions={[
                  { id: "action", header: "Action", width: 110, cell: (c) => <Badge color={actionColor(c.action)}>{c.action}</Badge> },
                  { id: "logical", header: "Logical ID", width: 180, cell: (c) => c.logicalId },
                  {
                    id: "physical",
                    header: "Physical ID",
                    cell: (c) =>
                      c.physicalId ? (
                        c.consoleHref ? (
                          <ConsoleLink href={c.consoleHref}>{c.physicalId}</ConsoleLink>
                        ) : (
                          c.physicalId
                        )
                      ) : (
                        "-"
                      ),
                  },
                  { id: "type", header: "Resource type", width: 210, cell: (c) => c.resourceType },
                  {
                    id: "replacement",
                    header: "Replacement",
                    width: 130,
                    cell: (c) =>
                      c.replacement === "True" ? (
                        <StatusIndicator type="warning">True</StatusIndicator>
                      ) : c.replacement === "Conditional" ? (
                        <StatusIndicator type="info">Conditional</StatusIndicator>
                      ) : (
                        c.replacement || "False"
                      ),
                  },
                  {
                    id: "details",
                    header: "Modified properties",
                    cell: (c) =>
                      c.details.length
                        ? c.details.map((d) => `${d.attribute}${d.name ? `.${d.name}` : ""}${d.requiresRecreation ? ` (${d.requiresRecreation})` : ""}`).join(", ")
                        : c.scope.join(", ") || "-",
                  },
                ]}
                empty={<Box textAlign="center">No resource changes in this change set.</Box>}
              />
            ),
          },
          {
            id: "inputs",
            label: "Inputs",
            content: (
              <SpaceBetween size="l">
                <Container header={<Header variant="h2">Capabilities</Header>}>
                  {cs.capabilities.length ? cs.capabilities.join(", ") : "None"}
                </Container>
                <Table
                  items={cs.parameters}
                  trackBy="key"
                  header={<Header variant="h2" counter={`(${cs.parameters.length})`}>Parameters</Header>}
                  columnDefinitions={[
                    { id: "key", header: "Key", cell: (p) => p.key },
                    { id: "value", header: "Value", cell: (p) => p.value || "-" },
                  ]}
                  empty={<Box textAlign="center">No parameters.</Box>}
                />
              </SpaceBetween>
            ),
          },
        ]}
      />

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete change set ${cs.name}`}
          confirmLabel="Delete"
          onDismiss={() => setDeleting(false)}
          onConfirm={async () => {
            const dest = stackHref(cs.stackId, "change-sets");
            const res = await run(
              () =>
                api(
                  `/api/cloudformation/change-sets?stackId=${encodeURIComponent(cs.stackId)}&name=${encodeURIComponent(cs.id)}`,
                  { method: "DELETE" },
                ),
              `Change set ${cs.name} deleted.`,
              { successPath: dest },
            );
            if (res.ok) {
              setDeleting(false);
              await refreshCfn();
              router.push(dest);
            }
          }}
        >
          <Box>Delete change set <b>{cs.name}</b>?</Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
