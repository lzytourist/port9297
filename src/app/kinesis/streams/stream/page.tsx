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
import RadioGroup from "@cloudscape-design/components/radio-group";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import Textarea from "@cloudscape-design/components/textarea";
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { METRIC_RANGES, MetricChart, type MetricSeries } from "@/components/dynamodb-table";
import { useApi } from "@/components/InstanceProvider";
import {
  copyable,
  dataStreamHref,
  kinesisCrumbs,
  KinesisStatusIndicator,
  KinesisTagsTab,
  PutStreamRecordsModal,
  refreshKinesis,
} from "@/components/kinesis";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { formatBytes, formatDate } from "@/lib/format";
import {
  consumerNameError,
  pollKinesis,
  resourcePolicyJsonError,
  retentionHoursError,
  SHARD_LEVEL_METRICS,
  shardCountError,
  type DataStreamDetails,
  type GetStreamRecordsResult,
  type ShardIteratorMode,
  type StreamConsumerInfo,
  type StreamMode,
  type StreamRecordView,
} from "@/lib/kinesis";

export default function DataStreamDetailPage() {
  return (
    <Suspense>
      <DataStreamDetailView />
    </Suspense>
  );
}

function prettyPayload(rec: StreamRecordView): string {
  if (rec.isBinary) return rec.dataBase64;
  try {
    return JSON.stringify(JSON.parse(rec.dataText), null, 2);
  } catch {
    return rec.dataText;
  }
}

function DataStreamDetailView() {
  const router = useRouter();
  const params = useSearchParams();
  const name = params.get("name") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "viewer");
  const run = useAction();

  const { data, error, isLoading, mutate } = useApi<DataStreamDetails>(
    name ? `/api/kinesis/stream?name=${encodeURIComponent(name)}` : null,
    {
      refreshInterval: (d) =>
        d ? pollKinesis([d.status, ...d.consumers.map((c) => c.status)]) : 0,
    },
  );

  const [putting, setPutting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editingMode, setEditingMode] = useState(false);
  const [editingShards, setEditingShards] = useState(false);
  const [editingRetention, setEditingRetention] = useState(false);
  const [editingEncryption, setEditingEncryption] = useState(false);
  const [editingMonitoring, setEditingMonitoring] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState(false);
  const [registeringConsumer, setRegisteringConsumer] = useState(false);
  const [deregistering, setDeregistering] = useState<StreamConsumerInfo | null>(null);

  useBreadcrumbs(kinesisCrumbs("streams", { text: data?.name || name || "Stream", href: dataStreamHref(name) }));

  if (isLoading) return <StatusIndicator type="loading">Loading data stream</StatusIndicator>;
  if (error || !data) {
    return (
      <Alert type="error" header="Couldn't load data stream">
        {error?.message}
      </Alert>
    );
  }

  const stream = data;
  const active = stream.status === "ACTIVE";

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button variant="primary" disabled={!active} onClick={() => setPutting(true)}>
              Put records
            </Button>
            <Button onClick={() => setDeleting(true)}>Delete</Button>
          </SpaceBetween>
        }
      >
        {stream.name}
      </Header>

      <Container header={<Header variant="h2">Data stream summary</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="ARN">{copyable(stream.arn)}</Field>
          <Field label="Status">
            <KinesisStatusIndicator status={stream.status} />
          </Field>
          <Field label="Capacity mode">{stream.mode === "ON_DEMAND" ? "On-demand" : "Provisioned"}</Field>
          <Field label="Open shards">{stream.openShardCount !== undefined ? stream.openShardCount : "-"}</Field>
          <Field label="Data retention">
            {stream.retentionHours
              ? `${stream.retentionHours} hours (${Math.round((stream.retentionHours / 24) * 10) / 10} days)`
              : "-"}
          </Field>
          <Field label="Encryption">
            {stream.encryptionType === "KMS" ? `KMS (${stream.kmsKeyId || "aws/kinesis"})` : "Disabled"}
          </Field>
          <Field label="Enhanced fan-out consumers">{stream.consumers.length}</Field>
          <Field label="Created">{formatDate(stream.createdAt)}</Field>
        </ColumnLayout>
      </Container>

      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "viewer",
            label: "Data viewer",
            content: <DataViewerTab stream={stream} onPut={() => setPutting(true)} />,
          },
          {
            id: "config",
            label: "Configuration",
            content: (
              <SpaceBetween size="l">
                <Container
                  header={
                    <Header
                      variant="h2"
                      actions={
                        <SpaceBetween direction="horizontal" size="xs">
                          <Button disabled={!active} onClick={() => setEditingMode(true)}>
                            Edit capacity mode
                          </Button>
                          {stream.mode === "PROVISIONED" && (
                            <Button disabled={!active} onClick={() => setEditingShards(true)}>
                              Edit shard count
                            </Button>
                          )}
                        </SpaceBetween>
                      }
                    >
                      Capacity &amp; shards
                    </Header>
                  }
                >
                  <SpaceBetween size="m">
                    <ColumnLayout columns={3} variant="text-grid">
                      <Field label="Capacity mode">{stream.mode === "ON_DEMAND" ? "On-demand" : "Provisioned"}</Field>
                      <Field label="Open shards">{stream.openShardCount ?? 0}</Field>
                      <Field label="Total shards (including closed)">{stream.shards.length}</Field>
                    </ColumnLayout>

                    <Table
                      items={stream.shards}
                      trackBy="shardId"
                      header={<Header variant="h3" counter={`(${stream.shards.length})`}>Shards</Header>}
                      columnDefinitions={[
                        { id: "id", header: "Shard ID", cell: (s) => copyable(s.shardId) },
                        {
                          id: "state",
                          header: "State",
                          cell: (s) => (
                            <StatusIndicator type={s.closed ? "stopped" : "success"}>{s.closed ? "Closed" : "Open"}</StatusIndicator>
                          ),
                        },
                        { id: "parent", header: "Parent shard", cell: (s) => s.parentShardId || "-" },
                        {
                          id: "hash",
                          header: "Hash key range",
                          cell: (s) => `${s.startingHashKey.slice(0, 12)}… – ${s.endingHashKey.slice(0, 12)}…`,
                        },
                        {
                          id: "seq",
                          header: "Starting sequence",
                          cell: (s) => copyable(s.startingSequenceNumber),
                        },
                      ]}
                      empty={<Box textAlign="center">Shards will appear once the stream is ACTIVE.</Box>}
                    />
                  </SpaceBetween>
                </Container>

                <ColumnLayout columns={2}>
                  <Container
                    header={
                      <Header
                        variant="h2"
                        actions={
                          <Button disabled={!active} onClick={() => setEditingRetention(true)}>
                            Edit
                          </Button>
                        }
                      >
                        Data retention
                      </Header>
                    }
                  >
                    <Field label="Retention period">
                      {stream.retentionHours ? `${stream.retentionHours} hours` : "24 hours"}
                    </Field>
                  </Container>

                  <Container
                    header={
                      <Header
                        variant="h2"
                        actions={
                          <Button disabled={!active} onClick={() => setEditingEncryption(true)}>
                            Edit
                          </Button>
                        }
                      >
                        Encryption
                      </Header>
                    }
                  >
                    <ColumnLayout columns={2} variant="text-grid">
                      <Field label="Server-side encryption">
                        {stream.encryptionType === "KMS" ? "Enabled (KMS)" : "Disabled"}
                      </Field>
                      <Field label="KMS key">{stream.kmsKeyId ? copyable(stream.kmsKeyId) : "-"}</Field>
                    </ColumnLayout>
                  </Container>
                </ColumnLayout>

                <Container
                  header={
                    <Header
                      variant="h2"
                      actions={
                        <Button disabled={!active} onClick={() => setEditingMonitoring(true)}>
                          Edit
                        </Button>
                      }
                    >
                      Enhanced (shard-level) metrics
                    </Header>
                  }
                >
                  {stream.enhancedMetrics.length ? (
                    <Box>{stream.enhancedMetrics.join(", ")}</Box>
                  ) : (
                    <Box color="text-body-secondary">No shard-level metrics enabled (stream-level metrics are always collected).</Box>
                  )}
                </Container>
              </SpaceBetween>
            ),
          },
          {
            id: "consumers",
            label: `Consumers (${stream.consumers.length})`,
            content: (
              <Table
                items={stream.consumers}
                trackBy="arn"
                header={
                  <Header
                    variant="h2"
                    counter={`(${stream.consumers.length})`}
                    description="Enhanced fan-out consumers receive dedicated 2 MiB/sec read throughput per shard."
                    actions={
                      <Button variant="primary" disabled={!active} onClick={() => setRegisteringConsumer(true)}>
                        Register consumer
                      </Button>
                    }
                  >
                    Enhanced fan-out consumers
                  </Header>
                }
                columnDefinitions={[
                  { id: "name", header: "Consumer name", cell: (c) => c.name },
                  { id: "status", header: "Status", cell: (c) => <KinesisStatusIndicator status={c.status} /> },
                  { id: "arn", header: "Consumer ARN", cell: (c) => copyable(c.arn) },
                  { id: "created", header: "Created", cell: (c) => formatDate(c.createdAt) },
                  {
                    id: "actions",
                    header: "Actions",
                    cell: (c) => (
                      <Button variant="inline-link" onClick={() => setDeregistering(c)}>
                        Deregister
                      </Button>
                    ),
                  },
                ]}
                empty={<Box textAlign="center">No enhanced fan-out consumers registered.</Box>}
              />
            ),
          },
          {
            id: "monitoring",
            label: "Monitoring",
            content: <KinesisMonitoringTab streamName={stream.name} />,
          },
          {
            id: "policy",
            label: "Access policy",
            content: (
              <Container
                header={
                  <Header
                    variant="h2"
                    actions={
                      <Button disabled={!active} onClick={() => setEditingPolicy(true)}>
                        {stream.resourcePolicy ? "Edit policy" : "Create policy"}
                      </Button>
                    }
                  >
                    Resource-based policy
                  </Header>
                }
              >
                {stream.resourcePolicy ? (
                  <CodeBlock label="Policy JSON" code={stream.resourcePolicy} />
                ) : (
                  <Box color="text-body-secondary">No resource-based policy attached to this data stream.</Box>
                )}
              </Container>
            ),
          },
          {
            id: "tags",
            label: `Tags (${stream.tags.length})`,
            content: (
              <KinesisTagsTab
                endpoint="/api/kinesis/stream"
                streamName={stream.name}
                tags={stream.tags}
                onSaved={() => void mutate()}
              />
            ),
          },
        ]}
      />

      {putting && (
        <PutStreamRecordsModal
          streamName={stream.name}
          onDismiss={() => setPutting(false)}
          onDone={() => {
            setPutting(false);
            void mutate();
          }}
        />
      )}

      {editingMode && (
        <EditModeModal
          stream={stream}
          onDismiss={() => setEditingMode(false)}
          onDone={() => {
            setEditingMode(false);
            void mutate();
          }}
        />
      )}

      {editingShards && (
        <EditShardsModal
          stream={stream}
          onDismiss={() => setEditingShards(false)}
          onDone={() => {
            setEditingShards(false);
            void mutate();
          }}
        />
      )}

      {editingRetention && (
        <EditRetentionModal
          stream={stream}
          onDismiss={() => setEditingRetention(false)}
          onDone={() => {
            setEditingRetention(false);
            void mutate();
          }}
        />
      )}

      {editingEncryption && (
        <EditEncryptionModal
          stream={stream}
          onDismiss={() => setEditingEncryption(false)}
          onDone={() => {
            setEditingEncryption(false);
            void mutate();
          }}
        />
      )}

      {editingMonitoring && (
        <EditMonitoringModal
          stream={stream}
          onDismiss={() => setEditingMonitoring(false)}
          onDone={() => {
            setEditingMonitoring(false);
            void mutate();
          }}
        />
      )}

      {editingPolicy && (
        <EditPolicyModal
          stream={stream}
          onDismiss={() => setEditingPolicy(false)}
          onDone={() => {
            setEditingPolicy(false);
            void mutate();
          }}
        />
      )}

      {registeringConsumer && (
        <RegisterConsumerModal
          streamName={stream.name}
          onDismiss={() => setRegisteringConsumer(false)}
          onDone={() => {
            setRegisteringConsumer(false);
            void mutate();
          }}
        />
      )}

      {deregistering && (
        <ConfirmModal
          visible
          title={`Deregister consumer ${deregistering.name}`}
          confirmLabel="Deregister"
          onDismiss={() => setDeregistering(null)}
          onConfirm={async () => {
            const res = await run(
              () =>
                api("/api/kinesis/stream", {
                  method: "POST",
                  body: JSON.stringify({ action: "deregister-consumer", consumerArn: deregistering.arn }),
                }),
              `Consumer ${deregistering.name} deregistered.`,
            );
            if (res.ok) {
              setDeregistering(null);
              await mutate();
            }
          }}
        >
          <Box>
            Deregister enhanced fan-out consumer <b>{deregistering.name}</b> from <b>{stream.name}</b>?
          </Box>
        </ConfirmModal>
      )}

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete data stream ${stream.name}`}
          confirmLabel="Delete"
          confirmPhrase={stream.name}
          onDismiss={() => setDeleting(false)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/kinesis/stream?name=${encodeURIComponent(stream.name)}`, { method: "DELETE" }),
              `Data stream ${stream.name} deleted.`,
              { successPath: "/kinesis/streams" },
            );
            if (res.ok) {
              await refreshKinesis();
              router.push("/kinesis/streams");
            }
          }}
        >
          <Box>
            Permanently delete data stream <b>{stream.name}</b> and all its shards and consumers?
          </Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

// ---------- Data Viewer Tab ----------

function DataViewerTab({ stream, onPut }: { stream: DataStreamDetails; onPut: () => void }) {
  const run = useAction();
  const [shardId, setShardId] = useState("");
  const [iteratorMode, setIteratorMode] = useState<ShardIteratorMode>("TRIM_HORIZON");
  const [sequenceNumber, setSequenceNumber] = useState("");
  const [timestamp, setTimestamp] = useState("");
  const [limit, setLimit] = useState("25");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [records, setRecords] = useState<StreamRecordView[]>([]);
  const [nextIterator, setNextIterator] = useState<string | null>(null);
  const [millisBehind, setMillisBehind] = useState<number | null>(null);
  const [selected, setSelected] = useState<StreamRecordView[]>([]);

  const effectiveShardId = shardId || stream.shards[0]?.shardId || "";
  const shardOptions = stream.shards.map((s) => ({
    value: s.shardId,
    label: `${s.shardId}${s.closed ? " (closed)" : " (open)"}`,
    description: s.parentShardId ? `Parent: ${s.parentShardId}` : undefined,
  }));

  async function fetchRecords(useNextIterator: boolean) {
    setBusy(true);
    setError(null);
    const qs = new URLSearchParams({ name: stream.name, limit });
    if (useNextIterator && nextIterator) {
      qs.set("iterator", nextIterator);
    } else {
      qs.set("shardId", effectiveShardId);
      qs.set("mode", iteratorMode);
      if ((iteratorMode === "AT_SEQUENCE_NUMBER" || iteratorMode === "AFTER_SEQUENCE_NUMBER") && sequenceNumber.trim()) {
        qs.set("seq", sequenceNumber.trim());
      }
      if (iteratorMode === "AT_TIMESTAMP" && timestamp.trim()) {
        qs.set("ts", timestamp.trim());
      }
    }
    const res = await run(() => api<GetStreamRecordsResult>(`/api/kinesis/records?${qs.toString()}`), undefined, {
      inlineError: true,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setRecords(res.value.records);
    setNextIterator(res.value.nextShardIterator);
    setMillisBehind(res.value.millisBehindLatest);
    setSelected(res.value.records[0] ? [res.value.records[0]] : []);
  }

  const activeRecord = selected[0] ?? null;

  return (
    <SpaceBetween size="l">
      <Container
        header={
          <Header
            variant="h2"
            description="Read records directly from any shard using GetShardIterator and GetRecords."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={stream.status !== "ACTIVE"} onClick={onPut}>
                  Put records
                </Button>
                {nextIterator && (
                  <Button loading={busy} onClick={() => void fetchRecords(true)}>
                    Get next records
                  </Button>
                )}
                <Button
                  variant="primary"
                  loading={busy}
                  disabled={!effectiveShardId || stream.status !== "ACTIVE"}
                  onClick={() => void fetchRecords(false)}
                >
                  Get records
                </Button>
              </SpaceBetween>
            }
          >
            Shard reader
          </Header>
        }
      >
        <SpaceBetween size="m">
          <ColumnLayout columns={3}>
            <FormField label="Shard">
              <Select
                selectedOption={shardOptions.find((o) => o.value === effectiveShardId) ?? null}
                options={shardOptions}
                placeholder="Select a shard"
                empty="No shards available yet"
                onChange={({ detail }) => {
                  setShardId(detail.selectedOption.value ?? "");
                  setNextIterator(null);
                }}
              />
            </FormField>
            <FormField label="Starting position">
              <Select
                selectedOption={{ value: iteratorMode, label: iteratorMode }}
                options={[
                  { value: "TRIM_HORIZON", label: "TRIM_HORIZON", description: "Oldest untrimmed record in the shard" },
                  { value: "LATEST", label: "LATEST", description: "Only new records written after this point" },
                  { value: "AT_SEQUENCE_NUMBER", label: "AT_SEQUENCE_NUMBER", description: "Exact sequence number" },
                  { value: "AFTER_SEQUENCE_NUMBER", label: "AFTER_SEQUENCE_NUMBER", description: "Immediately after sequence number" },
                  { value: "AT_TIMESTAMP", label: "AT_TIMESTAMP", description: "Starting from an ISO timestamp" },
                ]}
                onChange={({ detail }) => {
                  setIteratorMode((detail.selectedOption.value as ShardIteratorMode) ?? "TRIM_HORIZON");
                  setNextIterator(null);
                }}
              />
            </FormField>
            <FormField label="Max records">
              <Select
                selectedOption={{ value: limit, label: limit }}
                options={["10", "25", "50", "100"].map((v) => ({ value: v, label: v }))}
                onChange={({ detail }) => setLimit(detail.selectedOption.value ?? "25")}
              />
            </FormField>
          </ColumnLayout>

          {(iteratorMode === "AT_SEQUENCE_NUMBER" || iteratorMode === "AFTER_SEQUENCE_NUMBER") && (
            <FormField label="Starting sequence number">
              <Input value={sequenceNumber} placeholder="496..." onChange={({ detail }) => setSequenceNumber(detail.value)} />
            </FormField>
          )}
          {iteratorMode === "AT_TIMESTAMP" && (
            <FormField label="Timestamp (ISO-8601)">
              <Input value={timestamp} placeholder="2026-01-01T00:00:00Z" onChange={({ detail }) => setTimestamp(detail.value)} />
            </FormField>
          )}

          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Container>

      <Table
        items={records}
        trackBy="sequenceNumber"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            variant="h2"
            counter={`(${records.length})`}
            description={millisBehind !== null ? `Millis behind latest: ${millisBehind} ms` : undefined}
          >
            Records
          </Header>
        }
        columnDefinitions={[
          { id: "seq", header: "Sequence number", cell: (r) => copyable(r.sequenceNumber) },
          { id: "pk", header: "Partition key", cell: (r) => r.partitionKey },
          { id: "ts", header: "Approximate arrival", cell: (r) => formatDate(r.arrivalTimestamp) },
          { id: "size", header: "Size", cell: (r) => formatBytes(r.byteLength) },
          {
            id: "preview",
            header: "Data",
            cell: (r) => (
              <Box variant="code" fontSize="body-s">
                {r.dataText.length > 90 ? `${r.dataText.slice(0, 90)}…` : r.dataText}
              </Box>
            ),
          },
        ]}
        empty={<Box textAlign="center">Select a shard and click Get records (or Put records first).</Box>}
      />

      {activeRecord && (
        <Container header={<Header variant="h2">Record payload ({activeRecord.partitionKey})</Header>}>
          <SpaceBetween size="s">
            <CodeBlock label={activeRecord.isBinary ? "Base64 payload" : "Decoded payload"} code={prettyPayload(activeRecord)} />
            {!activeRecord.isBinary && <CodeBlock label="Raw Base64" code={activeRecord.dataBase64} />}
          </SpaceBetween>
        </Container>
      )}
    </SpaceBetween>
  );
}

// ---------- Monitoring Tab ----------

function KinesisMonitoringTab({ streamName }: { streamName: string }) {
  const [hours, setHours] = useState("1");
  const { data, isLoading, mutate } = useApi<Record<string, MetricSeries[]>>(
    `/api/kinesis/metrics?kind=kinesis&name=${encodeURIComponent(streamName)}&hours=${hours}`,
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
        CloudWatch metrics (AWS/Kinesis)
      </Header>

      <ColumnLayout columns={2}>
        <MetricChart title="Incoming records" unit="Count" series={data?.incomingRecords} hours={h} loading={isLoading} />
        <MetricChart title="Incoming bytes" unit="Bytes" series={data?.incomingBytes} hours={h} loading={isLoading} />
        <MetricChart title="GetRecords (records)" unit="Count" series={data?.outgoingRecords} hours={h} loading={isLoading} />
        <MetricChart title="GetRecords iterator age" unit="Milliseconds" series={data?.iteratorAge} hours={h} loading={isLoading} />
      </ColumnLayout>
    </SpaceBetween>
  );
}

// ---------- Configuration Modals ----------

function EditModeModal(props: { stream: DataStreamDetails; onDismiss: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<StreamMode>(props.stream.mode);
  return (
    <FormModal
      title="Edit capacity mode"
      submitLabel="Save changes"
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () => api("/api/kinesis/stream", { method: "PATCH", body: JSON.stringify({ name: props.stream.name, kind: "mode", mode }) }),
          `Updated capacity mode to ${mode}.`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshKinesis();
          props.onDone();
        }
        return res;
      }}
    >
      <FormField label="Capacity mode">
        <RadioGroup
          value={mode}
          onChange={({ detail }) => setMode(detail.value === "PROVISIONED" ? "PROVISIONED" : "ON_DEMAND")}
          items={[
            { value: "ON_DEMAND", label: "On-demand" },
            { value: "PROVISIONED", label: "Provisioned" },
          ]}
        />
      </FormField>
    </FormModal>
  );
}

function EditShardsModal(props: { stream: DataStreamDetails; onDismiss: () => void; onDone: () => void }) {
  const [shards, setShards] = useState(props.stream.openShardCount ?? 1);
  const problem = shardCountError("PROVISIONED", shards);
  return (
    <FormModal
      title="Update shard count (reshard)"
      submitLabel="Update shards"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/kinesis/stream", {
              method: "PATCH",
              body: JSON.stringify({ name: props.stream.name, kind: "shards", shardCount: shards }),
            }),
          `Resharding ${props.stream.name} to ${shards} open shard(s).`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshKinesis();
          props.onDone();
        }
        return res;
      }}
    >
      <FormField
        label="Target open shard count"
        description="Uses uniform scaling. AWS recommends scaling up to 2x or down to 0.5x of the current shard count per step."
      >
        <Input type="number" value={String(shards)} onChange={({ detail }) => setShards(Number(detail.value))} />
      </FormField>
    </FormModal>
  );
}

function EditRetentionModal(props: { stream: DataStreamDetails; onDismiss: () => void; onDone: () => void }) {
  const [hours, setHours] = useState(props.stream.retentionHours ?? 24);
  const problem = retentionHoursError(hours);
  return (
    <FormModal
      title="Edit data retention period"
      submitLabel="Save changes"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/kinesis/stream", {
              method: "PATCH",
              body: JSON.stringify({ name: props.stream.name, kind: "retention", retentionHours: hours }),
            }),
          `Updated retention period to ${hours} hours.`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshKinesis();
          props.onDone();
        }
        return res;
      }}
    >
      <FormField label="Retention period (hours)" description="Minimum 24 hours (1 day), maximum 8,760 hours (365 days).">
        <Input type="number" value={String(hours)} onChange={({ detail }) => setHours(Number(detail.value))} />
      </FormField>
    </FormModal>
  );
}

function EditEncryptionModal(props: { stream: DataStreamDetails; onDismiss: () => void; onDone: () => void }) {
  const { data: kmsData } = useApi<{ keys: { id: string; arn: string; alias?: string; description?: string }[] }>(
    "/api/dynamodb/resources?type=kms",
  );
  const [enabled, setEnabled] = useState(props.stream.encryptionType === "KMS");
  const [keyId, setKeyId] = useState(props.stream.kmsKeyId || "alias/aws/kinesis");

  const keyOptions = [
    { value: "alias/aws/kinesis", label: "aws/kinesis (AWS managed key)", description: "alias/aws/kinesis" },
    ...(kmsData?.keys ?? []).map((k) => ({
      value: k.arn,
      label: k.alias || k.id,
      description: k.description || k.arn,
    })),
  ];

  return (
    <FormModal
      title="Edit server-side encryption"
      submitLabel="Save changes"
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/kinesis/stream", {
              method: "PATCH",
              body: JSON.stringify({ name: props.stream.name, kind: "encryption", enabled, kmsKeyId: keyId }),
            }),
          enabled ? "Enabling KMS encryption." : "Disabling KMS encryption.",
          { inlineError: true },
        );
        if (res.ok) {
          await refreshKinesis();
          props.onDone();
        }
        return res;
      }}
    >
      <Checkbox checked={enabled} onChange={({ detail }) => setEnabled(detail.checked)}>
        Enable server-side encryption (KMS)
      </Checkbox>
      {enabled && (
        <FormField label="KMS key">
          <Select
            selectedOption={keyOptions.find((o) => o.value === keyId) ?? { value: keyId, label: keyId }}
            options={keyOptions}
            onChange={({ detail }) => setKeyId(detail.selectedOption.value ?? "alias/aws/kinesis")}
          />
        </FormField>
      )}
    </FormModal>
  );
}

function EditMonitoringModal(props: { stream: DataStreamDetails; onDismiss: () => void; onDone: () => void }) {
  const [selected, setSelected] = useState<string[]>(props.stream.enhancedMetrics);
  const toggle = (m: string, checked: boolean) =>
    setSelected((prev) => (checked ? [...new Set([...prev, m])] : prev.filter((x) => x !== m)));

  return (
    <FormModal
      title="Edit enhanced (shard-level) metrics"
      submitLabel="Save changes"
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/kinesis/stream", {
              method: "PATCH",
              body: JSON.stringify({ name: props.stream.name, kind: "monitoring", metrics: selected }),
            }),
          "Updated shard-level metrics.",
          { inlineError: true },
        );
        if (res.ok) props.onDone();
        return res;
      }}
    >
      <SpaceBetween size="xs">
        {SHARD_LEVEL_METRICS.map((m) => (
          <Checkbox key={m} checked={selected.includes(m)} onChange={({ detail }) => toggle(m, detail.checked)}>
            {m}
          </Checkbox>
        ))}
      </SpaceBetween>
    </FormModal>
  );
}

function EditPolicyModal(props: { stream: DataStreamDetails; onDismiss: () => void; onDone: () => void }) {
  const defaultPolicy = JSON.stringify(
    {
      Version: "2012-10-17",
      Statement: [
        {
          Sid: "AllowRead",
          Effect: "Allow",
          Principal: { AWS: "000000000000" },
          Action: ["kinesis:GetRecords", "kinesis:GetShardIterator", "kinesis:DescribeStreamSummary"],
          Resource: props.stream.arn,
        },
      ],
    },
    null,
    2,
  );
  const [policy, setPolicy] = useState(props.stream.resourcePolicy ?? defaultPolicy);
  const problem = resourcePolicyJsonError(policy);

  return (
    <FormModal
      title="Edit resource-based policy"
      submitLabel={policy.trim() ? "Save policy" : "Delete policy"}
      size="large"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/kinesis/stream", {
              method: "PATCH",
              body: JSON.stringify({ name: props.stream.name, kind: "policy", policy }),
            }),
          policy.trim() ? "Resource policy saved." : "Resource policy deleted.",
          { inlineError: true },
        );
        if (res.ok) props.onDone();
        return res;
      }}
    >
      <FormField
        label="Policy document (JSON)"
        description="Leave blank and submit to delete the resource policy."
      >
        <Textarea rows={12} value={policy} onChange={({ detail }) => setPolicy(detail.value)} />
      </FormField>
    </FormModal>
  );
}

function RegisterConsumerModal(props: { streamName: string; onDismiss: () => void; onDone: () => void }) {
  const [consumerName, setConsumerName] = useState("");
  const problem = consumerNameError(consumerName.trim());
  return (
    <FormModal
      title="Register enhanced fan-out consumer"
      submitLabel="Register consumer"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/kinesis/stream", {
              method: "POST",
              body: JSON.stringify({
                action: "register-consumer",
                streamName: props.streamName,
                consumerName: consumerName.trim(),
              }),
            }),
          `Registered consumer ${consumerName.trim()}.`,
          { inlineError: true },
        );
        if (res.ok) props.onDone();
        return res;
      }}
    >
      <FormField label="Consumer name" constraintText="1 to 128 characters: letters, digits, _, -, and .">
        <Input value={consumerName} placeholder="analytics-consumer" onChange={({ detail }) => setConsumerName(detail.value)} />
      </FormField>
    </FormModal>
  );
}
