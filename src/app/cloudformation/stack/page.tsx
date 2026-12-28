"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import Modal from "@cloudscape-design/components/modal";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import TextFilter from "@cloudscape-design/components/text-filter";
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import {
  cfnCrumbs,
  CfnDriftIndicator,
  CfnStatusIndicator,
  changeSetHref,
  copyable,
  DeleteStackModal,
  downloadText,
  refreshCfn,
  stackHref,
  StackPolicyModal,
  TerminationProtectionModal,
  updateStackHref,
} from "@/components/cloudformation";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import {
  isCfnInProgress,
  isDeletedStack,
  pollCfn,
  stackNameFromId,
  type ChangeSetSummary,
  type ResourceDrift,
  type StackDetails,
  type StackEvent,
  type StackResource,
} from "@/lib/cloudformation";

export default function StackDetailPage() {
  return (
    <Suspense>
      <StackDetailView />
    </Suspense>
  );
}

function StackDetailView() {
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "info");
  const run = useAction();

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [termOpen, setTermOpen] = useState(false);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [policyInitial, setPolicyInitial] = useState("");
  const [detectingDrift, setDetectingDrift] = useState(false);

  const { data: stack, error, isLoading, mutate } = useApi<StackDetails>(
    id ? `/api/cloudformation/stack?id=${encodeURIComponent(id)}` : null,
    { refreshInterval: (d) => pollCfn(d ? [d.status] : []) },
  );
  const { data: resourcesData, mutate: mutateResources } = useApi<{ resources: StackResource[] }>(
    id ? `/api/cloudformation/stack/resources?id=${encodeURIComponent(id)}` : null,
    { refreshInterval: () => (stack && isCfnInProgress(stack.status) ? 2000 : 0) },
  );

  const displayName = stack?.name ?? stackNameFromId(id);
  useBreadcrumbs(cfnCrumbs("stacks", { text: displayName || "Stack", href: stackHref(id) }));

  if (isLoading) return <StatusIndicator type="loading">Loading stack</StatusIndicator>;
  if (error || !stack) {
    return (
      <Alert type="error" header="Couldn't load stack">
        {error?.message}
      </Alert>
    );
  }

  const deleted = isDeletedStack(stack.status);
  const inProgress = isCfnInProgress(stack.status);

  async function runDriftDetection() {
    if (!stack) return;
    setDetectingDrift(true);
    const res = await run(
      () =>
        api<{ stackDriftStatus: string; driftedResourceCount: number }>("/api/cloudformation/stack/drift", {
          method: "POST",
          body: JSON.stringify({ id: stack.id }),
        }),
      (d) => `Drift detection finished: ${d.stackDriftStatus} (${d.driftedResourceCount} drifted resource(s)).`,
    );
    setDetectingDrift(false);
    if (res.ok) {
      await refreshCfn();
      await mutate();
      setTab("drift");
    }
  }

  async function openStackPolicy() {
    if (!stack) return;
    const res = await run(() =>
      api<{ policyBody: string }>(`/api/cloudformation/stack/policy?id=${encodeURIComponent(stack.id)}`),
    );
    if (res.ok) {
      setPolicyInitial(res.value.policyBody);
      setPolicyOpen(true);
    }
  }

  async function runQuickAction(action: "cancel-update" | "continue-rollback" | "rollback", label: string) {
    if (!stack) return;
    const res = await run(
      () => api("/api/cloudformation/stack", { method: "POST", body: JSON.stringify({ id: stack.id, action }) }),
      `${label} initiated for ${stack.name}.`,
    );
    if (res.ok) {
      await refreshCfn();
      await mutate();
    }
  }

  const tabs = [
    { id: "info", label: "Stack info", content: <StackInfoTab stack={stack} /> },
    { id: "events", label: "Events", content: <StackEventsTab stack={stack} /> },
    {
      id: "resources",
      label: `Resources (${resourcesData?.resources.length ?? 0})`,
      content: <StackResourcesTab resources={resourcesData?.resources ?? []} onRefresh={() => mutateResources()} />,
    },
    { id: "outputs", label: `Outputs (${stack.outputs.length})`, content: <StackOutputsTab stack={stack} /> },
    { id: "parameters", label: `Parameters (${stack.parameters.length})`, content: <StackParametersTab stack={stack} /> },
    { id: "template", label: "Template", content: <StackTemplateTab stack={stack} /> },
    { id: "change-sets", label: "Change sets", content: <StackChangeSetsTab stack={stack} /> },
    {
      id: "drift",
      label: "Drift",
      content: <StackDriftTab stack={stack} detecting={detectingDrift} onDetect={runDriftDetection} />,
    },
  ];

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description={stack.description}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button
              iconName="refresh"
              ariaLabel="Refresh"
              onClick={() => {
                void mutate();
                void mutateResources();
              }}
            />
            <ButtonDropdown
              disabled={deleted}
              expandToViewport
              items={[
                { id: "detect-drift", text: "Detect drift", disabled: inProgress },
                { id: "termination", text: "Edit termination protection" },
                { id: "policy", text: "Edit stack policy" },
                { id: "changeset", text: "Create change set for current stack", disabled: inProgress },
                { id: "cancel-update", text: "Cancel update stack", disabled: stack.status !== "UPDATE_IN_PROGRESS" },
                {
                  id: "continue-rollback",
                  text: "Continue update rollback",
                  disabled: stack.status !== "UPDATE_ROLLBACK_FAILED",
                },
                {
                  id: "rollback",
                  text: "Roll back stack",
                  disabled: stack.status !== "CREATE_FAILED" && stack.status !== "UPDATE_FAILED",
                },
              ]}
              onItemClick={({ detail }) => {
                if (detail.id === "detect-drift") void runDriftDetection();
                else if (detail.id === "termination") setTermOpen(true);
                else if (detail.id === "policy") void openStackPolicy();
                else if (detail.id === "changeset") router.push(updateStackHref(stack.id, "changeset"));
                else if (detail.id === "cancel-update") void runQuickAction("cancel-update", "Cancel update");
                else if (detail.id === "continue-rollback") void runQuickAction("continue-rollback", "Continue update rollback");
                else if (detail.id === "rollback") void runQuickAction("rollback", "Rollback");
              }}
            >
              Stack actions
            </ButtonDropdown>
            <Button disabled={deleted || inProgress} onClick={() => router.push(updateStackHref(stack.id))}>
              Update
            </Button>
            <Button disabled={deleted} onClick={() => setDeleteOpen(true)}>
              Delete
            </Button>
          </SpaceBetween>
        }
      >
        {stack.name}
      </Header>

      <Tabs
        activeTabId={tabs.some((t) => t.id === tab) ? tab : "info"}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={tabs}
      />

      {deleteOpen && (
        <DeleteStackModal
          stack={stack}
          failedResources={(resourcesData?.resources ?? []).filter((r) => r.status === "DELETE_FAILED")}
          afterDeletePath="/cloudformation"
          onDismiss={() => setDeleteOpen(false)}
          onDone={() => setDeleteOpen(false)}
        />
      )}

      {termOpen && (
        <TerminationProtectionModal
          stackId={stack.id}
          stackName={stack.name}
          current={stack.terminationProtection}
          onDismiss={() => setTermOpen(false)}
          onDone={() => {
            setTermOpen(false);
            void mutate();
          }}
        />
      )}

      {policyOpen && (
        <StackPolicyModal
          stackId={stack.id}
          stackName={stack.name}
          initialPolicy={policyInitial}
          onDismiss={() => setPolicyOpen(false)}
          onDone={() => setPolicyOpen(false)}
        />
      )}
    </SpaceBetween>
  );
}

function StackInfoTab({ stack }: { stack: StackDetails }) {
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Overview</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Stack ID">{copyable(stack.id)}</Field>
          <Field label="Status">
            <CfnStatusIndicator status={stack.status} />
          </Field>
          <Field label="Status reason">{stack.statusReason || "-"}</Field>
          <Field label="Created time">{formatDate(stack.createdAt)}</Field>
          <Field label="Updated time">{formatDate(stack.updatedAt)}</Field>
          <Field label="Deleted time">{formatDate(stack.deletedAt)}</Field>
          <Field label="Drift status">
            <CfnDriftIndicator status={stack.driftStatus} />
          </Field>
          <Field label="Last drift check time">{formatDate(stack.lastDriftCheckAt)}</Field>
          <Field label="Termination protection">{stack.terminationProtection ? "Activated" : "Deactivated"}</Field>
          <Field label="Rollback on failure">{stack.disableRollback ? "Disabled" : "Enabled"}</Field>
          <Field label="IAM role">{stack.roleArn || "-"}</Field>
          <Field label="Timeout">{stack.timeoutInMinutes ? `${stack.timeoutInMinutes} min` : "-"}</Field>
          <Field label="Capabilities">{stack.capabilities.length ? stack.capabilities.join(", ") : "-"}</Field>
          <Field label="Notification ARNs">{stack.notificationArns.length ? stack.notificationArns.join(", ") : "-"}</Field>
          <Field label="Parent stack">
            {stack.parentId ? <ConsoleLink href={stackHref(stack.parentId)}>{stackNameFromId(stack.parentId)}</ConsoleLink> : "-"}
          </Field>
        </ColumnLayout>
      </Container>

      <Table
        items={stack.tags}
        header={<Header variant="h2" counter={`(${stack.tags.length})`}>Tags</Header>}
        columnDefinitions={[
          { id: "key", header: "Key", cell: (t) => t.key },
          { id: "value", header: "Value", cell: (t) => t.value || "-" },
        ]}
        empty={<Box textAlign="center">No tags on this stack.</Box>}
      />
    </SpaceBetween>
  );
}

function StackEventsTab({ stack }: { stack: StackDetails }) {
  const { data, isLoading, mutate } = useApi<{ events: StackEvent[] }>(
    `/api/cloudformation/stack/events?id=${encodeURIComponent(stack.id)}`,
    { refreshInterval: () => (isCfnInProgress(stack.status) ? 2000 : 0) },
  );
  const [filter, setFilter] = useState("");
  const events = (data?.events ?? []).filter((e) => {
    const q = filter.toLowerCase();
    return !q || [e.logicalId, e.resourceType, e.status, e.statusReason ?? "", e.physicalId ?? ""].some((v) => v.toLowerCase().includes(q));
  });

  return (
    <Table
      items={events}
      loading={isLoading}
      trackBy="id"
      header={
        <Header
          variant="h2"
          counter={`(${events.length})`}
          actions={<Button iconName="refresh" ariaLabel="Refresh events" onClick={() => mutate()} />}
        >
          Events
        </Header>
      }
      filter={<TextFilter filteringText={filter} filteringPlaceholder="Filter events" onChange={({ detail }) => setFilter(detail.filteringText)} />}
      columnDefinitions={[
        { id: "time", header: "Timestamp", width: 190, cell: (e) => formatDate(e.timestamp) },
        { id: "logical", header: "Logical ID", width: 180, cell: (e) => e.logicalId },
        { id: "status", header: "Status", width: 210, cell: (e) => <CfnStatusIndicator status={e.status} /> },
        { id: "reason", header: "Status reason", cell: (e) => e.statusReason || "-" },
        { id: "type", header: "Resource type", width: 220, cell: (e) => e.resourceType },
      ]}
      empty={<Box textAlign="center">No events recorded yet.</Box>}
    />
  );
}

function StackResourcesTab({ resources, onRefresh }: { resources: StackResource[]; onRefresh: () => void }) {
  const [filter, setFilter] = useState("");
  const shown = resources.filter((r) => {
    const q = filter.toLowerCase();
    return !q || [r.logicalId, r.physicalId ?? "", r.resourceType, r.status, r.driftStatus].some((v) => v.toLowerCase().includes(q));
  });
  return (
    <Table
      items={shown}
      trackBy="logicalId"
      header={
        <Header
          variant="h2"
          counter={`(${shown.length})`}
          actions={<Button iconName="refresh" ariaLabel="Refresh resources" onClick={onRefresh} />}
        >
          Resources
        </Header>
      }
      filter={<TextFilter filteringText={filter} filteringPlaceholder="Filter resources" onChange={({ detail }) => setFilter(detail.filteringText)} />}
      columnDefinitions={[
        { id: "logical", header: "Logical ID", width: 180, cell: (r) => r.logicalId },
        {
          id: "physical",
          header: "Physical ID",
          cell: (r) =>
            r.physicalId ? (
              r.consoleHref ? (
                <ConsoleLink href={r.consoleHref}>{r.physicalId}</ConsoleLink>
              ) : (
                copyable(r.physicalId)
              )
            ) : (
              "-"
            ),
        },
        { id: "type", header: "Type", width: 220, cell: (r) => r.resourceType },
        { id: "status", header: "Status", width: 190, cell: (r) => <CfnStatusIndicator status={r.status} /> },
        { id: "drift", header: "Drift status", width: 130, cell: (r) => <CfnDriftIndicator status={r.driftStatus} /> },
      ]}
      empty={<Box textAlign="center">No resources in this stack.</Box>}
    />
  );
}

function StackOutputsTab({ stack }: { stack: StackDetails }) {
  return (
    <Table
      items={stack.outputs}
      trackBy="key"
      header={<Header variant="h2" counter={`(${stack.outputs.length})`}>Outputs</Header>}
      columnDefinitions={[
        { id: "key", header: "Key", width: 200, cell: (o) => o.key },
        { id: "value", header: "Value", cell: (o) => copyable(o.value) },
        { id: "desc", header: "Description", cell: (o) => o.description || "-" },
        {
          id: "export",
          header: "Export name",
          width: 220,
          cell: (o) => (o.exportName ? <ConsoleLink href="/cloudformation/exports">{o.exportName}</ConsoleLink> : "-"),
        },
      ]}
      empty={<Box textAlign="center">This stack defines no outputs.</Box>}
    />
  );
}

function StackParametersTab({ stack }: { stack: StackDetails }) {
  return (
    <Table
      items={stack.parameters}
      trackBy="key"
      header={<Header variant="h2" counter={`(${stack.parameters.length})`}>Parameters</Header>}
      columnDefinitions={[
        { id: "key", header: "Key", width: 240, cell: (p) => p.key },
        { id: "value", header: "Value", cell: (p) => p.value || "-" },
        { id: "resolved", header: "Resolved value", cell: (p) => p.resolvedValue || "-" },
      ]}
      empty={<Box textAlign="center">This stack defines no parameters.</Box>}
    />
  );
}

function StackTemplateTab({ stack }: { stack: StackDetails }) {
  const [stage, setStage] = useState<"Original" | "Processed">("Original");
  const { data, isLoading } = useApi<{ templateBody: string; stagesAvailable: string[] }>(
    `/api/cloudformation/stack/template?id=${encodeURIComponent(stack.id)}&stage=${stage}`,
  );
  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <SegmentedControl
                selectedId={stage}
                label="Template stage"
                onChange={({ detail }) => setStage(detail.selectedId as "Original" | "Processed")}
                options={[
                  { id: "Original", text: "Original" },
                  { id: "Processed", text: "Processed" },
                ]}
              />
              <Button
                disabled={!data?.templateBody}
                onClick={() => data?.templateBody && downloadText(`${stack.name}-${stage.toLowerCase()}.yaml`, data.templateBody)}
              >
                Download
              </Button>
            </SpaceBetween>
          }
        >
          Template
        </Header>
      }
    >
      {isLoading ? (
        <StatusIndicator type="loading">Loading template</StatusIndicator>
      ) : (
        <CodeBlock label="Template" code={data?.templateBody || ""} />
      )}
    </Container>
  );
}

function StackChangeSetsTab({ stack }: { stack: StackDetails }) {
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ changeSets: ChangeSetSummary[] }>(
    `/api/cloudformation/change-sets?stackId=${encodeURIComponent(stack.id)}`,
    { refreshInterval: (d) => pollCfn((d?.changeSets ?? []).map((c) => c.status)) },
  );
  const [selected, setSelected] = useState<ChangeSetSummary[]>([]);
  const [deleting, setDeleting] = useState<ChangeSetSummary | null>(null);
  const [executing, setExecuting] = useState(false);

  const chosen = selected[0] ?? null;
  const deleted = isDeletedStack(stack.status);

  async function executeSelected() {
    if (!chosen) return;
    setExecuting(true);
    const res = await run(
      () =>
        api("/api/cloudformation/change-sets", {
          method: "POST",
          body: JSON.stringify({ action: "execute", stackId: stack.id, name: chosen.id }),
        }),
      `Executing change set ${chosen.name}.`,
    );
    setExecuting(false);
    if (res.ok) {
      setSelected([]);
      await refreshCfn();
      await mutate();
    }
  }

  return (
    <SpaceBetween size="m">
      <Table
        items={data?.changeSets ?? []}
        loading={isLoading}
        trackBy="id"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            variant="h2"
            counter={`(${data?.changeSets.length ?? 0})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh change sets" onClick={() => mutate()} />
                <Button
                  disabled={!chosen || chosen.executionStatus !== "AVAILABLE"}
                  loading={executing}
                  onClick={() => void executeSelected()}
                >
                  Execute change set
                </Button>
                <Button disabled={!chosen} onClick={() => chosen && setDeleting(chosen)}>
                  Delete
                </Button>
                <Button variant="primary" disabled={deleted} onClick={() => router.push(updateStackHref(stack.id, "changeset"))}>
                  Create change set
                </Button>
              </SpaceBetween>
            }
          >
            Change sets
          </Header>
        }
        columnDefinitions={[
          {
            id: "name",
            header: "Change set name",
            cell: (cs) => <ConsoleLink href={changeSetHref(stack.id, cs.id)}>{cs.name}</ConsoleLink>,
          },
          { id: "status", header: "Status", cell: (cs) => <CfnStatusIndicator status={cs.status} /> },
          { id: "exec", header: "Execution status", cell: (cs) => <CfnStatusIndicator status={cs.executionStatus} /> },
          { id: "created", header: "Created time", cell: (cs) => formatDate(cs.createdAt) },
          { id: "desc", header: "Description", cell: (cs) => cs.description || "-" },
        ]}
        empty={<Box textAlign="center">No change sets for this stack.</Box>}
      />

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete change set ${deleting.name}`}
          confirmLabel="Delete"
          onDismiss={() => setDeleting(null)}
          onConfirm={async () => {
            const res = await run(
              () =>
                api(
                  `/api/cloudformation/change-sets?stackId=${encodeURIComponent(stack.id)}&name=${encodeURIComponent(deleting.id)}`,
                  { method: "DELETE" },
                ),
              `Change set ${deleting.name} deleted.`,
            );
            if (res.ok) {
              setDeleting(null);
              setSelected([]);
              await mutate();
            }
          }}
        >
          <Box>Delete change set <b>{deleting.name}</b> without executing it?</Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

function StackDriftTab({ stack, detecting, onDetect }: { stack: StackDetails; detecting: boolean; onDetect: () => Promise<void> }) {
  const { data, isLoading, mutate } = useApi<{ drifts: ResourceDrift[] }>(
    `/api/cloudformation/stack/drift?id=${encodeURIComponent(stack.id)}`,
  );
  const [inspecting, setInspecting] = useState<ResourceDrift | null>(null);
  const deleted = isDeletedStack(stack.status);

  return (
    <SpaceBetween size="l">
      <Container
        header={
          <Header
            variant="h2"
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh drift" onClick={() => mutate()} />
                <Button
                  variant="primary"
                  disabled={deleted || isCfnInProgress(stack.status)}
                  loading={detecting}
                  onClick={async () => {
                    await onDetect();
                    await mutate();
                  }}
                >
                  Detect drift
                </Button>
              </SpaceBetween>
            }
          >
            Stack drift status
          </Header>
        }
      >
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Drift status">
            <CfnDriftIndicator status={stack.driftStatus} />
          </Field>
          <Field label="Last drift check time">{formatDate(stack.lastDriftCheckAt)}</Field>
          <Field label="Drifted resources">
            {(data?.drifts ?? []).filter((d) => d.driftStatus !== "IN_SYNC" && d.driftStatus !== "NOT_CHECKED").length}
          </Field>
        </ColumnLayout>
      </Container>

      <Table
        items={data?.drifts ?? []}
        loading={isLoading}
        trackBy="logicalId"
        header={<Header variant="h2" counter={`(${data?.drifts.length ?? 0})`}>Resource drift status</Header>}
        columnDefinitions={[
          { id: "logical", header: "Logical ID", cell: (d) => d.logicalId },
          {
            id: "physical",
            header: "Physical ID",
            cell: (d) =>
              d.physicalId ? (
                d.consoleHref ? (
                  <ConsoleLink href={d.consoleHref}>{d.physicalId}</ConsoleLink>
                ) : (
                  d.physicalId
                )
              ) : (
                "-"
              ),
          },
          { id: "type", header: "Type", cell: (d) => d.resourceType },
          { id: "status", header: "Drift status", cell: (d) => <CfnDriftIndicator status={d.driftStatus} /> },
          {
            id: "diff",
            header: "Details",
            cell: (d) =>
              d.propertyDifferences.length > 0 || d.expectedProperties || d.actualProperties ? (
                <Button variant="inline-link" onClick={() => setInspecting(d)}>
                  View drift details ({d.propertyDifferences.length} diff)
                </Button>
              ) : (
                "-"
              ),
          },
        ]}
        empty={<Box textAlign="center">Run &ldquo;Detect drift&rdquo; to compare live resource properties against the stack template.</Box>}
      />

      {inspecting && (
        <Modal
          visible
          size="large"
          header={`Drift details: ${inspecting.logicalId} (${inspecting.resourceType})`}
          onDismiss={() => setInspecting(null)}
          footer={
            <Box float="right">
              <Button variant="primary" onClick={() => setInspecting(null)}>
                Close
              </Button>
            </Box>
          }
        >
          <SpaceBetween size="l">
            <Table
              items={inspecting.propertyDifferences}
              header={<Header variant="h3" counter={`(${inspecting.propertyDifferences.length})`}>Property differences</Header>}
              columnDefinitions={[
                { id: "path", header: "Property path", cell: (p) => p.path },
                { id: "type", header: "Change type", cell: (p) => p.type },
                { id: "expected", header: "Expected", cell: (p) => p.expected || "-" },
                { id: "actual", header: "Actual", cell: (p) => p.actual || "-" },
              ]}
              empty={<Box textAlign="center">No property differences reported.</Box>}
            />
            <ColumnLayout columns={2}>
              <Container header={<Header variant="h3">Expected properties</Header>}>
                <CodeBlock label="Expected properties" code={prettyJson(inspecting.expectedProperties)} />
              </Container>
              <Container header={<Header variant="h3">Actual properties</Header>}>
                <CodeBlock label="Actual properties" code={prettyJson(inspecting.actualProperties)} />
              </Container>
            </ColumnLayout>
          </SpaceBetween>
        </Modal>
      )}
    </SpaceBetween>
  );
}

function prettyJson(raw?: string): string {
  if (!raw) return "{}";
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}
