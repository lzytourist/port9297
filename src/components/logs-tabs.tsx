"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { groupPath, putSetting, refreshGroup } from "@/components/logs";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import {
  destinationType,
  EVALUATION_FREQUENCIES,
  groupPageHref,
  logStreamNameError,
  MAX_SUBSCRIPTION_FILTERS,
  parseDataProtectionPolicy,
  streamHref,
  type Anomaly,
  type AnomalyDetector,
  type InsightRule,
  type LogGroupSummary,
  type LogStreamSummary,
  type MetricFilter,
  type SubscriptionFilter,
} from "@/lib/logs";

interface TabProps {
  group: LogGroupSummary;
}

const empty = (text: string, action?: React.ReactNode) => (
  <Box textAlign="center" color="inherit">
    <SpaceBetween size="xs">
      <b>{text}</b>
      {action}
    </SpaceBetween>
  </Box>
);

// ---------- Log streams ----------

export function StreamsTab({ group }: TabProps) {
  const router = useRouter();
  const run = useAction();
  const [prefix, setPrefix] = useState("");
  const [applied, setApplied] = useState("");
  const path = `/api/logs/streams?${new URLSearchParams({ group: group.name, ...(applied ? { prefix: applied } : {}) })}`;
  const { data, isLoading, mutate } = useApi<{ streams: LogStreamSummary[]; nextToken?: string }>(path);
  const [more, setMore] = useState<{ streams: LogStreamSummary[]; token?: string } | null>(null);
  const [selected, setSelected] = useState<LogStreamSummary[]>([]);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const streams = [...(data?.streams ?? []), ...(more?.streams ?? [])];
  const token = more ? more.token : data?.nextToken;
  return (
    <>
      <Table
        loading={isLoading}
        items={streams}
        trackBy="name"
        selectionType="multi"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={`(${streams.length}${token ? "+" : ""})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh log streams" onClick={() => { setMore(null); void mutate(); }} />
                <Button disabled={!selected.length} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button onClick={() => setCreating(true)}>Create log stream</Button>
                <Button variant="primary" onClick={() => router.push(groupPageHref("search", group.name))}>
                  Search all log streams
                </Button>
              </SpaceBetween>
            }
          >
            Log streams
          </Header>
        }
        filter={
          <TextFilter
            filteringText={prefix}
            filteringPlaceholder="Filter log streams or try prefix search"
            onChange={({ detail }) => {
              setPrefix(detail.filteringText);
              setMore(null);
              setApplied(detail.filteringText);
            }}
          />
        }
        columnDefinitions={[
          { id: "name", header: "Log stream", cell: (s) => <ConsoleLink href={streamHref(group.name, s.name)}>{s.name}</ConsoleLink> },
          { id: "last", header: "Last event time", cell: (s) => formatDate(s.lastEventAt) },
          { id: "first", header: "First event time", cell: (s) => formatDate(s.firstEventAt) },
          { id: "created", header: "Creation time", cell: (s) => formatDate(s.createdAt) },
        ]}
        footer={
          token ? (
            <Box textAlign="center">
              <Button
                onClick={async () => {
                  const done = await run(() => api<{ streams: LogStreamSummary[]; nextToken?: string }>(`${path}&token=${encodeURIComponent(token)}`));
                  if (done.ok) setMore({ streams: [...(more?.streams ?? []), ...done.value.streams], token: done.value.nextToken });
                }}
              >
                Load more
              </Button>
            </Box>
          ) : undefined
        }
        empty={empty("No log streams", <Box color="inherit">Log streams appear when something sends events to this log group.</Box>)}
      />
      {creating && (
        <CreateStreamModal
          group={group.name}
          onDismiss={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            setMore(null);
            void mutate();
          }}
        />
      )}
      <ConfirmModal
        visible={deleting}
        title={selected.length === 1 ? "Delete log stream" : `Delete ${selected.length} log streams`}
        confirmLabel="Delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(
            () => api("/api/logs/streams", { method: "DELETE", body: JSON.stringify({ group: group.name, streams: selected.map((s) => s.name) }) }),
            selected.length === 1 ? `The log stream ${selected[0].name} was deleted.` : `${selected.length} log streams were deleted.`,
          );
          if (done.ok) {
            setDeleting(false);
            setSelected([]);
            setMore(null);
            await Promise.all([mutate(), refreshGroup(group.name)]);
          }
        }}
      >
        <Box>The selected log streams and their events will be deleted. You can&apos;t undo this.</Box>
      </ConfirmModal>
    </>
  );
}

function CreateStreamModal({ group, onDismiss, onCreated }: { group: string; onDismiss: () => void; onCreated: () => void }) {
  const run = useAction();
  const [name, setName] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = logStreamNameError(name);
  return (
    <Modal
      visible
      onDismiss={onDismiss}
      header="Create log stream"
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                const done = await run(() => api("/api/logs/streams", { method: "POST", body: JSON.stringify({ group, stream: name }) }), `The log stream ${name} was created.`, { inlineError: true });
                if (done.ok) onCreated();
                else setError(done.error);
              }}
            >
              Create
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <FormField label="Log stream name" errorText={touched ? problem : undefined}>
          <Input value={name} placeholder="Enter a log stream name" onChange={({ detail }) => setName(detail.value)} />
        </FormField>
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}

// ---------- Tags ----------

export function TagsTab({ group }: TabProps) {
  const router = useRouter();
  const { data, isLoading } = useApi<{ tags: { key: string; value: string }[] }>(groupPath(group.name, "tags"));
  return (
    <Table
      loading={isLoading}
      items={data?.tags ?? []}
      header={
        <Header counter={`(${data?.tags.length ?? 0})`} actions={<Button onClick={() => router.push(groupPageHref("tags", group.name))}>Manage tags</Button>}>
          Tags
        </Header>
      }
      columnDefinitions={[
        { id: "key", header: "Key", cell: (t) => t.key },
        { id: "value", header: "Value", cell: (t) => t.value || "-" },
      ]}
      empty={empty("No tags")}
    />
  );
}

// ---------- Metric filters ----------

export function MetricFiltersTab({ group }: TabProps) {
  const router = useRouter();
  const run = useAction();
  const path = groupPath(group.name, "metricFilters");
  const { data, isLoading, mutate } = useApi<{ filters: MetricFilter[] }>(path);
  const [selected, setSelected] = useState<MetricFilter[]>([]);
  const [deleting, setDeleting] = useState(false);
  return (
    <>
      <Table
        loading={isLoading}
        items={data?.filters ?? []}
        trackBy="name"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={`(${data?.filters.length ?? 0})`}
            description="Metric filters turn matching log events into CloudWatch metric data points."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!selected.length} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button disabled={!selected.length} onClick={() => router.push(groupPageHref("metric-filter", group.name, { filter: selected[0].name }))}>
                  Edit
                </Button>
                <Button variant="primary" onClick={() => router.push(groupPageHref("metric-filter", group.name))}>
                  Create metric filter
                </Button>
              </SpaceBetween>
            }
          >
            Metric filters
          </Header>
        }
        columnDefinitions={[
          { id: "name", header: "Filter name", cell: (f) => f.name },
          { id: "pattern", header: "Filter pattern", cell: (f) => <code>{f.pattern || "(all events)"}</code> },
          { id: "metric", header: "Metric", cell: (f) => `${f.namespace} / ${f.metricName}` },
          { id: "value", header: "Metric value", cell: (f) => f.metricValue },
          { id: "default", header: "Default value", cell: (f) => f.defaultValue ?? "-" },
          { id: "unit", header: "Unit", cell: (f) => f.unit ?? "-" },
          { id: "dimensions", header: "Dimensions", cell: (f) => (f.dimensions.length ? f.dimensions.map((d) => `${d.key}=${d.value}`).join(", ") : "-") },
        ]}
        empty={empty("No metric filters", <Button onClick={() => router.push(groupPageHref("metric-filter", group.name))}>Create metric filter</Button>)}
      />
      <ConfirmModal
        visible={deleting}
        title="Delete metric filter"
        confirmLabel="Delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const f = selected[0];
          const done = await run(() => api(`/api/logs/metric-filters?${new URLSearchParams({ group: group.name, filter: f.name })}`, { method: "DELETE" }), `The metric filter ${f.name} was deleted.`);
          if (done.ok) {
            setDeleting(false);
            setSelected([]);
            await Promise.all([mutate(), refreshGroup(group.name)]);
          }
        }}
      >
        <Box>The metric filter {selected[0]?.name} will stop publishing data points. Its existing metric data stays in CloudWatch.</Box>
      </ConfirmModal>
    </>
  );
}

// ---------- Subscription filters ----------

export function SubscriptionFiltersTab({ group }: TabProps) {
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ filters: SubscriptionFilter[] }>(groupPath(group.name, "subscriptionFilters"));
  const [selected, setSelected] = useState<SubscriptionFilter[]>([]);
  const [deleting, setDeleting] = useState(false);
  const full = (data?.filters.length ?? 0) >= MAX_SUBSCRIPTION_FILTERS;
  return (
    <>
      <Table
        loading={isLoading}
        items={data?.filters ?? []}
        trackBy="name"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={`(${data?.filters.length ?? 0}/${MAX_SUBSCRIPTION_FILTERS})`}
            description="Subscription filters deliver matching log events, as they arrive, to another service."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!selected.length} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <ButtonDropdown
                  variant="primary"
                  disabled={full}
                  items={[
                    { id: "lambda", text: "Create Lambda subscription filter" },
                    { id: "kinesis", text: "Create Kinesis subscription filter" },
                  ]}
                  onItemClick={({ detail }) => router.push(groupPageHref("subscription-filter", group.name, { type: detail.id }))}
                >
                  Create
                </ButtonDropdown>
              </SpaceBetween>
            }
          >
            Subscription filters
          </Header>
        }
        columnDefinitions={[
          { id: "name", header: "Subscription filter name", cell: (f) => f.name },
          { id: "pattern", header: "Filter pattern", cell: (f) => <code>{f.pattern || "(all events)"}</code> },
          { id: "type", header: "Destination type", cell: (f) => destinationType(f.destinationArn) },
          { id: "arn", header: "Destination ARN", cell: (f) => f.destinationArn },
          { id: "distribution", header: "Distribution", cell: (f) => f.distribution ?? "-" },
          { id: "created", header: "Creation time", cell: (f) => formatDate(f.createdAt) },
        ]}
        empty={empty("No subscription filters")}
      />
      <ConfirmModal
        visible={deleting}
        title="Delete subscription filter"
        confirmLabel="Delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const f = selected[0];
          const done = await run(() => api(`/api/logs/subscription-filters?${new URLSearchParams({ group: group.name, filter: f.name })}`, { method: "DELETE" }), `The subscription filter ${f.name} was deleted.`);
          if (done.ok) {
            setDeleting(false);
            setSelected([]);
            await mutate();
          }
        }}
      >
        <Box>Log events will no longer be delivered to {selected[0] ? destinationType(selected[0].destinationArn) : ""}.</Box>
      </ConfirmModal>
    </>
  );
}

// ---------- Contributor Insights ----------

const RANGES = [
  { id: "1", text: "1h" },
  { id: "3", text: "3h" },
  { id: "12", text: "12h" },
  { id: "24", text: "1d" },
  { id: "72", text: "3d" },
  { id: "168", text: "1w" },
];

export function ContributorInsightsTab({ group }: TabProps) {
  const router = useRouter();
  return (
    <InsightRulesView
      path={groupPath(group.name, "insightRules")}
      description="Contributor Insights rules find the top contributors in this log group's events, such as the IP addresses with the most requests."
      onCreate={() => router.push(groupPageHref("contributor-insights", group.name))}
    />
  );
}

/** Contributor Insights rules (with Enable, Disable, Delete and the selected rule's report). */
export function InsightRulesView({ path, description, onCreate, showGroups = false, variant }: { path: string; description: string; onCreate: () => void; showGroups?: boolean; variant?: "full-page" }) {
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ rules: InsightRule[] }>(path);
  const [selected, setSelected] = useState<InsightRule[]>([]);
  const [deleting, setDeleting] = useState(false);
  const change = async (action: "enable" | "disable") => {
    const names = selected.map((r) => r.name);
    const done = await run(() => api("/api/logs/insight-rules", { method: "PUT", body: JSON.stringify({ names, action }) }), `The rule ${names[0]} was ${action}d.`);
    if (done.ok) await mutate();
  };
  const current = data?.rules.find((r) => r.name === selected[0]?.name);
  return (
    <SpaceBetween size="l">
      <Table
        loading={isLoading}
        items={data?.rules ?? []}
        trackBy="name"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        variant={variant}
        header={
          <Header
            variant={variant ? "awsui-h1-sticky" : undefined}
            counter={`(${data?.rules.length ?? 0})`}
            description={description}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!selected.length} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <ButtonDropdown
                  disabled={!selected.length}
                  items={[
                    { id: "enable", text: "Enable", disabled: current?.state === "ENABLED" },
                    { id: "disable", text: "Disable", disabled: current?.state !== "ENABLED" },
                  ]}
                  onItemClick={({ detail }) => change(detail.id as "enable" | "disable")}
                >
                  Actions
                </ButtonDropdown>
                <Button variant="primary" onClick={onCreate}>
                  Create rule
                </Button>
              </SpaceBetween>
            }
          >
            Contributor Insights rules
          </Header>
        }
        columnDefinitions={[
          { id: "name", header: "Rule name", cell: (r) => r.name },
          { id: "state", header: "State", cell: (r) => (r.state === "ENABLED" ? <StatusIndicator type="success">Enabled</StatusIndicator> : <StatusIndicator type="stopped">Disabled</StatusIndicator>) },
          ...(showGroups ? [{ id: "groups", header: "Log groups", cell: (r: InsightRule) => r.groups.join(", ") || "-" }] : []),
          { id: "keys", header: "Contribution keys", cell: (r) => (JSON.parse(r.definition || "{}").Contribution?.Keys ?? []).join(", ") || "-" },
        ]}
        empty={empty("No rules")}
      />
      {current && <RuleReport rule={current.name} />}
      <ConfirmModal
        visible={deleting}
        title="Delete rule"
        confirmLabel="Delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const name = selected[0].name;
          const done = await run(() => api("/api/logs/insight-rules", { method: "PUT", body: JSON.stringify({ names: [name], action: "delete" }) }), `The rule ${name} was deleted.`);
          if (done.ok) {
            setDeleting(false);
            setSelected([]);
            await mutate();
          }
        }}
      >
        <Box>The rule {selected[0]?.name} and its report will be deleted.</Box>
      </ConfirmModal>
    </SpaceBetween>
  );
}

function RuleReport({ rule }: { rule: string }) {
  const [hours, setHours] = useState("1");
  const { data, isLoading, mutate } = useApi<{ keyLabels: string[]; total: number; unique: number; contributors: { keys: string[]; value: number }[] }>(
    `/api/logs/insight-rules?${new URLSearchParams({ rule, hours })}`,
  );
  const labels = data?.keyLabels ?? [];
  return (
    <Table
      loading={isLoading}
      items={data?.contributors ?? []}
      header={
        <Header
          description={data ? `Total: ${data.total} · Unique contributors: ${data.unique}` : undefined}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <SegmentedControl selectedId={hours} onChange={({ detail }) => setHours(detail.selectedId)} label="Time range" options={RANGES} />
              <Button iconName="refresh" ariaLabel="Refresh report" onClick={() => mutate()} />
            </SpaceBetween>
          }
        >
          Top contributors: {rule}
        </Header>
      }
      columnDefinitions={[
        ...labels.map((label, i) => ({ id: `k${i}`, header: label, cell: (c: { keys: string[]; value: number }) => c.keys[i] ?? "-" })),
        { id: "value", header: "Value", cell: (c) => c.value },
      ]}
      empty={empty("No contributors in this time range")}
    />
  );
}

// ---------- Data protection ----------

export function DataProtectionTab({ group }: TabProps) {
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ document: string | null; updatedAt?: string }>(groupPath(group.name, "dataProtection"));
  const [deleting, setDeleting] = useState(false);
  const policy = parseDataProtectionPolicy(data?.document ?? undefined);
  const edit = () => router.push(groupPageHref("data-protection", group.name));
  return (
    <SpaceBetween size="l">
      <Container
        header={
          <Header
            variant="h2"
            description="A data protection policy finds sensitive data, such as email addresses, in log events and masks it. Masked data can be shown temporarily with Temporary unmask."
            actions={
              data?.document ? (
                <SpaceBetween direction="horizontal" size="xs">
                  <Button onClick={() => setDeleting(true)}>Delete</Button>
                  <Button onClick={edit}>Edit</Button>
                </SpaceBetween>
              ) : (
                <Button variant="primary" onClick={edit}>
                  Create policy
                </Button>
              )
            }
          >
            Data protection
          </Header>
        }
      >
        {isLoading ? (
          <StatusIndicator type="loading">Loading</StatusIndicator>
        ) : data?.document ? (
          <ColumnLayout columns={3} variant="text-grid">
            <Field label="Status">
              <StatusIndicator type="success">Activated</StatusIndicator>
            </Field>
            <Field label="Managed data identifiers">{policy.identifiers.join(", ") || "-"}</Field>
            <Field label="Custom data identifiers">{policy.custom.map((c) => c.name).join(", ") || "-"}</Field>
            <Field label="Audit destination log group">{policy.auditLogGroup || "-"}</Field>
            <Field label="Audit destination S3 bucket">{policy.auditBucket || "-"}</Field>
            <Field label="Last updated">{formatDate(data.updatedAt)}</Field>
          </ColumnLayout>
        ) : (
          <Box color="text-body-secondary">No data protection policy</Box>
        )}
      </Container>
      {data?.document && <CodeBlock label="Policy document" code={JSON.stringify(JSON.parse(data.document), null, 2)} />}
      <ConfirmModal
        visible={deleting}
        title="Delete data protection policy"
        confirmLabel="Delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(() => putSetting(group.name, "dataProtection", null), "The data protection policy was deleted.");
          if (done.ok) {
            setDeleting(false);
            await Promise.all([mutate(), refreshGroup(group.name)]);
          }
        }}
      >
        <Box>New log events will no longer be masked. Events masked before stay masked.</Box>
      </ConfirmModal>
    </SpaceBetween>
  );
}

// ---------- Field indexes ----------

export function FieldIndexesTab({ group }: TabProps) {
  const router = useRouter();
  const { data, isLoading } = useApi<{ fields: string[]; updatedAt?: string; indexes: { name: string; type: string; category?: string; lastEventAt?: string }[] }>(groupPath(group.name, "fieldIndexes"));
  return (
    <Table
      loading={isLoading}
      items={data?.indexes ?? []}
      header={
        <Header
          counter={`(${data?.indexes.length ?? 0})`}
          description="Indexed fields make Logs Insights queries that filter on them scan less data. Indexes apply to events ingested after they're created."
          actions={<Button onClick={() => router.push(groupPageHref("field-indexes", group.name))}>Manage field indexes for this log group</Button>}
        >
          Field indexes
        </Header>
      }
      columnDefinitions={[
        { id: "name", header: "Field", cell: (i) => i.name },
        { id: "type", header: "Type", cell: (i) => (i.type === "FACET" ? "Facet" : "Field index") },
        { id: "category", header: "Source", cell: (i) => (i.category === "CUSTOM" ? "Log group policy" : i.category ?? "-") },
        { id: "last", header: "Last event time", cell: (i) => formatDate(i.lastEventAt) },
      ]}
      empty={empty("No field indexes")}
    />
  );
}

// ---------- Transformer ----------

export function TransformerTab({ group }: TabProps) {
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ transformer: { config: Record<string, unknown>[]; updatedAt?: string } | null }>(groupPath(group.name, "transformer"));
  const [deleting, setDeleting] = useState(false);
  const steps = (data?.transformer?.config ?? []).map((c) => Object.entries(c)[0] ?? ["?", {}]);
  const edit = () => router.push(groupPageHref("transformer", group.name));
  return (
    <>
      <Table
        loading={isLoading}
        items={steps.map(([type, params], i) => ({ i, type, params }))}
        header={
          <Header
            counter={`(${steps.length})`}
            description="A transformer parses and changes log events as they're ingested, so they're stored as structured fields."
            actions={
              data?.transformer ? (
                <SpaceBetween direction="horizontal" size="xs">
                  <Button onClick={() => setDeleting(true)}>Delete</Button>
                  <Button onClick={edit}>Edit transformer</Button>
                </SpaceBetween>
              ) : (
                <Button variant="primary" onClick={edit}>
                  Create transformer
                </Button>
              )
            }
          >
            Transformer
          </Header>
        }
        columnDefinitions={[
          { id: "order", header: "Order", width: 90, cell: (s) => s.i + 1 },
          { id: "type", header: "Processor", cell: (s) => s.type },
          { id: "params", header: "Parameters", cell: (s) => <code>{JSON.stringify(s.params)}</code> },
        ]}
        empty={empty("No transformer")}
      />
      <ConfirmModal
        visible={deleting}
        title="Delete transformer"
        confirmLabel="Delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(() => putSetting(group.name, "transformer", null), "The transformer was deleted.");
          if (done.ok) {
            setDeleting(false);
            await mutate();
          }
        }}
      >
        <Box>New log events will be stored as they arrive, without transformation.</Box>
      </ConfirmModal>
    </>
  );
}

// ---------- Anomaly detection ----------

export function AnomalyDetectionTab({ group }: TabProps) {
  const router = useRouter();
  const run = useAction();
  const path = groupPath(group.name, "anomalyDetectors");
  const { data, isLoading, mutate } = useApi<{ detectors: AnomalyDetector[] }>(path);
  const [selected, setSelected] = useState<AnomalyDetector[]>([]);
  const [deleting, setDeleting] = useState(false);
  const detector = data?.detectors.find((d) => d.arn === selected[0]?.arn) ?? data?.detectors[0];
  const setEnabled = async (d: AnomalyDetector, enabled: boolean) => {
    const done = await run(
      () => api("/api/logs/anomaly-detectors", { method: "PUT", body: JSON.stringify({ arn: d.arn, enabled, detector: { frequency: d.frequency, pattern: d.pattern, visibilityDays: d.visibilityDays ?? 21 } }) }),
      `The anomaly detector was ${enabled ? "activated" : "deactivated"}.`,
    );
    if (done.ok) await mutate();
  };
  return (
    <SpaceBetween size="l">
      <Table
        loading={isLoading}
        items={data?.detectors ?? []}
        trackBy="arn"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={`(${data?.detectors.length ?? 0})`}
            description="An anomaly detector learns the usual patterns in this log group's events and reports unusual ones."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!selected.length} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <ButtonDropdown
                  disabled={!selected.length}
                  items={[
                    { id: "activate", text: "Activate", disabled: selected[0]?.status !== "PAUSED" && selected[0]?.status !== "DELETED" },
                    { id: "deactivate", text: "Deactivate", disabled: selected[0]?.status === "PAUSED" },
                  ]}
                  onItemClick={({ detail }) => setEnabled(selected[0], detail.id === "activate")}
                >
                  Actions
                </ButtonDropdown>
                <Button variant="primary" onClick={() => router.push(groupPageHref("anomaly-detector", group.name))}>
                  Configure
                </Button>
              </SpaceBetween>
            }
          >
            Anomaly detection
          </Header>
        }
        columnDefinitions={[
          { id: "name", header: "Detector name", cell: (d) => d.name || d.arn.split(":").pop() },
          { id: "status", header: "Status", cell: (d) => (d.status === "PAUSED" ? <StatusIndicator type="stopped">Paused</StatusIndicator> : <StatusIndicator type="success">{d.status === "ANALYZING" ? "Analyzing" : (d.status ?? "Active")}</StatusIndicator>) },
          { id: "frequency", header: "Evaluation frequency", cell: (d) => EVALUATION_FREQUENCIES.find((f) => f.value === d.frequency)?.label ?? d.frequency ?? "-" },
          { id: "pattern", header: "Filter pattern", cell: (d) => (d.pattern ? <code>{d.pattern}</code> : "-") },
          { id: "visibility", header: "Anomaly visibility time", cell: (d) => (d.visibilityDays ? `${d.visibilityDays} days` : "-") },
          { id: "created", header: "Creation time", cell: (d) => formatDate(d.createdAt) },
        ]}
        empty={empty("No anomaly detector", <Button onClick={() => router.push(groupPageHref("anomaly-detector", group.name))}>Configure</Button>)}
      />
      {detector && <AnomaliesTable detector={detector.arn} />}
      <ConfirmModal
        visible={deleting}
        title="Delete anomaly detector"
        confirmLabel="Delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(() => api(`/api/logs/anomaly-detectors?arn=${encodeURIComponent(selected[0].arn)}`, { method: "DELETE" }), "The anomaly detector was deleted.");
          if (done.ok) {
            setDeleting(false);
            setSelected([]);
            await Promise.all([mutate(), invalidate(path)]);
          }
        }}
      >
        <Box>The detector and the anomalies it found will be deleted.</Box>
      </ConfirmModal>
    </SpaceBetween>
  );
}

function AnomaliesTable({ detector }: { detector: string }) {
  const { data, isLoading, mutate } = useApi<{ anomalies: Anomaly[] }>(`/api/logs/anomaly-detectors?arn=${encodeURIComponent(detector)}`);
  return (
    <Table
      loading={isLoading}
      items={data?.anomalies ?? []}
      header={
        <Header counter={`(${data?.anomalies.length ?? 0})`} actions={<Button iconName="refresh" ariaLabel="Refresh anomalies" onClick={() => mutate()} />}>
          Anomalies
        </Header>
      }
      columnDefinitions={[
        { id: "priority", header: "Priority", cell: (a) => a.priority ?? "-" },
        { id: "description", header: "Description", cell: (a) => a.description ?? "-" },
        { id: "pattern", header: "Pattern", cell: (a) => (a.pattern ? <code>{a.pattern}</code> : "-") },
        { id: "state", header: "State", cell: (a) => a.state ?? "-" },
        { id: "first", header: "First seen", cell: (a) => formatDate(a.firstSeen) },
        { id: "last", header: "Last seen", cell: (a) => formatDate(a.lastSeen) },
      ]}
      empty={empty("No anomalies found yet", <Box color="inherit">The detector needs time to learn this log group&apos;s usual patterns.</Box>)}
    />
  );
}
