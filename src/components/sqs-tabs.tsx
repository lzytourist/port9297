"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { METRIC_RANGES, MetricChart, type MetricSeries } from "@/components/dynamodb-table";
import { useApi } from "@/components/InstanceProvider";
import { useAction } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { queuePath, refreshQueues } from "@/components/sqs";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { durationLabel, queueHref, queueNameOf, type MoveTask, type QueueDetails, type QueueSubscription, type QueueTrigger } from "@/lib/sqs";

interface TabProps {
  queue: QueueDetails;
}

const empty = (text: string, action?: React.ReactNode) => (
  <Box textAlign="center" color="inherit">
    <SpaceBetween size="xs">
      <b>{text}</b>
      {action}
    </SpaceBetween>
  </Box>
);

const page = (queue: string, p: string) => `/sqs/queues/${encodeURIComponent(queue)}/${p}`;

// ---------- SNS subscriptions ----------

export function SubscriptionsTab({ queue }: TabProps) {
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ subscriptions: QueueSubscription[] }>(queuePath(queue.name, "subscriptions"));
  const [selected, setSelected] = useState<QueueSubscription[]>([]);
  const [deleting, setDeleting] = useState(false);
  const subscribe = () => router.push(page(queue.name, "subscribe"));
  return (
    <>
      <Table
        loading={isLoading}
        items={data?.subscriptions ?? []}
        trackBy="arn"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={`(${data?.subscriptions.length ?? 0})`}
            description="Amazon SNS topics that deliver their messages to this queue."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!selected.length} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={subscribe}>
                  Subscribe to Amazon SNS topic
                </Button>
              </SpaceBetween>
            }
          >
            SNS subscriptions
          </Header>
        }
        columnDefinitions={[
          { id: "arn", header: "Subscription ARN", cell: (s) => s.arn },
          { id: "topic", header: "Topic ARN", cell: (s) => s.topicArn },
          { id: "raw", header: "Raw message delivery", cell: (s) => (s.rawDelivery ? "Enabled" : "Disabled") },
        ]}
        empty={empty("No subscriptions", <Button onClick={subscribe}>Subscribe to Amazon SNS topic</Button>)}
      />
      <ConfirmModal
        visible={deleting}
        title="Delete subscription"
        confirmLabel="Delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(() => api(`${queuePath(queue.name, "subscriptions")}?arn=${encodeURIComponent(selected[0].arn)}`, { method: "DELETE" }), "The subscription was deleted.");
          if (done.ok) {
            setDeleting(false);
            setSelected([]);
            await mutate();
          }
        }}
      >
        <Box>The topic {selected[0]?.topicArn.split(":").pop()} will stop sending messages to this queue. The queue&apos;s access policy isn&apos;t changed.</Box>
      </ConfirmModal>
    </>
  );
}

// ---------- Lambda triggers ----------

export function TriggersTab({ queue }: TabProps) {
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ triggers: QueueTrigger[] }>(queuePath(queue.name, "triggers"), { refreshInterval: 10_000 });
  const [selected, setSelected] = useState<QueueTrigger[]>([]);
  const [deleting, setDeleting] = useState(false);
  const configure = () => router.push(page(queue.name, "lambda-trigger"));
  return (
    <>
      <Table
        loading={isLoading}
        items={data?.triggers ?? []}
        trackBy="uuid"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={`(${data?.triggers.length ?? 0})`}
            description="Lambda functions that receive this queue's messages in batches."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!selected.length} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={configure}>
                  Configure Lambda function trigger
                </Button>
              </SpaceBetween>
            }
          >
            Lambda triggers
          </Header>
        }
        columnDefinitions={[
          { id: "uuid", header: "UUID", cell: (x) => x.uuid },
          { id: "fn", header: "ARN", cell: (x) => <ConsoleLink href={`/lambda/functions/${encodeURIComponent(x.functionArn.split(":").pop() ?? "")}`}>{x.functionArn}</ConsoleLink> },
          {
            id: "status",
            header: "Status",
            cell: (x) =>
              x.state === "Enabled" ? (
                <StatusIndicator type="success">Enabled</StatusIndicator>
              ) : /ing$/.test(x.state) ? (
                <StatusIndicator type="in-progress">{x.state}</StatusIndicator>
              ) : (
                <StatusIndicator type="stopped">{x.state}</StatusIndicator>
              ),
          },
          { id: "batch", header: "Batch size", cell: (x) => x.batchSize ?? "-" },
          { id: "modified", header: "Last modified", cell: (x) => formatDate(x.lastModified) },
        ]}
        empty={empty("No Lambda triggers", <Button onClick={configure}>Configure Lambda function trigger</Button>)}
      />
      <ConfirmModal
        visible={deleting}
        title="Delete Lambda trigger"
        confirmLabel="Delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(() => api(`${queuePath(queue.name, "triggers")}?uuid=${selected[0].uuid}`, { method: "DELETE" }), "The Lambda trigger was deleted.");
          if (done.ok) {
            setDeleting(false);
            setSelected([]);
            await mutate();
          }
        }}
      >
        <Box>The function {selected[0]?.functionArn.split(":").pop()} will stop receiving messages from this queue.</Box>
      </ConfirmModal>
    </>
  );
}

// ---------- Dead-letter queue ----------

export function DeadLetterTab({ queue }: TabProps) {
  const router = useRouter();
  let redrive: { deadLetterTargetArn?: string; maxReceiveCount?: number } | null = null;
  try {
    redrive = queue.attributes.RedrivePolicy ? JSON.parse(queue.attributes.RedrivePolicy) : null;
  } catch {
    redrive = null;
  }
  return (
    <SpaceBetween size="l">
      <Container
        header={
          <Header variant="h2" description="Where messages go after they've been received too many times without being deleted." actions={<Button onClick={() => router.push(page(queue.name, "edit"))}>Edit</Button>}>
            Dead-letter queue
          </Header>
        }
      >
        {redrive?.deadLetterTargetArn ? (
          <ColumnLayout columns={2} variant="text-grid">
            <Field label="Dead-letter queue">
              <ConsoleLink href={queueHref(queueNameOf(redrive.deadLetterTargetArn))}>{redrive.deadLetterTargetArn}</ConsoleLink>
            </Field>
            <Field label="Maximum receives">{redrive.maxReceiveCount ?? "-"}</Field>
          </ColumnLayout>
        ) : (
          <Box color="text-body-secondary">This queue doesn&apos;t have a dead-letter queue.</Box>
        )}
      </Container>
      <Table
        items={queue.deadLetterSources}
        header={
          <Header counter={`(${queue.deadLetterSources.length})`} description="Queues that use this queue as their dead-letter queue.">
            Source queues
          </Header>
        }
        columnDefinitions={[
          { id: "name", header: "Name", cell: (q) => <ConsoleLink href={queueHref(q.name)}>{q.name}</ConsoleLink> },
          { id: "arn", header: "ARN", cell: (q) => q.arn },
        ]}
        empty={empty("No source queues")}
      />
    </SpaceBetween>
  );
}

// ---------- Monitoring ----------

const METRIC_UNITS: Record<string, string> = { ApproximateAgeOfOldestMessage: "Seconds", SentMessageSize: "Bytes" };

export function MonitoringTab({ queue }: TabProps) {
  const [hours, setHours] = useState("3");
  const { data, isLoading, mutate } = useApi<Record<string, MetricSeries[]>>(`${queuePath(queue.name, "metrics")}?hours=${hours}`);
  const h = Number(hours);
  const charts = Object.entries(data ?? {});
  return (
    <SpaceBetween size="l">
      <Header
        variant="h2"
        description="CloudWatch metrics for this queue."
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <SegmentedControl selectedId={hours} onChange={({ detail }) => setHours(detail.selectedId)} label="Time range" options={METRIC_RANGES} />
            <Button iconName="refresh" ariaLabel="Refresh metrics" onClick={() => mutate()} />
          </SpaceBetween>
        }
      >
        Monitoring
      </Header>
      <ColumnLayout columns={3}>
        {(charts.length ? charts : [["", undefined] as const]).map(([id, series]) =>
          id ? <MetricChart key={id} title={series?.[0]?.label ?? id} unit={METRIC_UNITS[id] ?? "Count"} series={series} hours={h} loading={isLoading} /> : <MetricChart key="loading" title="Loading" unit="" hours={h} loading />,
        )}
      </ColumnLayout>
    </SpaceBetween>
  );
}

// ---------- Tagging ----------

export function TaggingTab({ queue }: TabProps) {
  const router = useRouter();
  return (
    <Table
      items={queue.tags}
      header={
        <Header counter={`(${queue.tags.length})`} actions={<Button onClick={() => router.push(page(queue.name, "edit"))}>Edit</Button>}>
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

// ---------- Access policy, encryption ----------

export function AccessPolicyTab({ queue }: TabProps) {
  const router = useRouter();
  const policy = queue.attributes.Policy;
  return (
    <Container header={<Header variant="h2" description="Who can access this queue." actions={<Button onClick={() => router.push(page(queue.name, "edit"))}>Edit</Button>}>Access policy</Header>}>
      {policy ? <CodeBlock label="Access policy" code={JSON.stringify(JSON.parse(policy), null, 2)} /> : <Box color="text-body-secondary">No access policy: only the queue owner can access the queue.</Box>}
    </Container>
  );
}

export function EncryptionTab({ queue }: TabProps) {
  const router = useRouter();
  const a = queue.attributes;
  return (
    <Container header={<Header variant="h2" actions={<Button onClick={() => router.push(page(queue.name, "edit"))}>Edit</Button>}>Encryption</Header>}>
      <ColumnLayout columns={3} variant="text-grid">
        <Field label="Server-side encryption">{queue.encryption === "Disabled" ? "Disabled" : <StatusIndicator type="success">Enabled</StatusIndicator>}</Field>
        <Field label="Encryption key type">{queue.encryption === "SSE-KMS" ? "AWS Key Management Service key (SSE-KMS)" : queue.encryption === "SSE-SQS" ? "Amazon SQS key (SSE-SQS)" : "-"}</Field>
        {queue.encryption === "SSE-KMS" && <Field label="KMS key">{a.KmsMasterKeyId}</Field>}
        {queue.encryption === "SSE-KMS" && <Field label="Data key reuse period">{durationLabel(Number(a.KmsDataKeyReusePeriodSeconds ?? 300))}</Field>}
      </ColumnLayout>
    </Container>
  );
}

// ---------- Dead-letter queue redrive tasks ----------

const taskStatus = (s: string) =>
  s === "COMPLETED" ? (
    <StatusIndicator type="success">Completed</StatusIndicator>
  ) : s === "RUNNING" ? (
    <StatusIndicator type="in-progress">Running</StatusIndicator>
  ) : s === "CANCELLING" || s === "CANCELLED" ? (
    <StatusIndicator type="stopped">{s === "CANCELLING" ? "Cancelling" : "Cancelled"}</StatusIndicator>
  ) : (
    <StatusIndicator type="error">{s === "FAILED" ? "Failed" : s}</StatusIndicator>
  );

export function RedriveTasksTab({ queue }: TabProps) {
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ tasks: MoveTask[] }>(queuePath(queue.name, "redrive"), { refreshInterval: 5_000 });
  const [cancelling, setCancelling] = useState<MoveTask | null>(null);
  const running = data?.tasks.find((x) => x.status === "RUNNING");
  return (
    <>
      <Table
        loading={isLoading}
        items={data?.tasks ?? []}
        header={
          <Header
            counter={`(${data?.tasks.length ?? 0})`}
            description="Tasks that move messages from this dead-letter queue back to a source queue or another queue."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!running} onClick={() => setCancelling(running ?? null)}>
                  Cancel DLQ redrive
                </Button>
                <Button variant="primary" disabled={!queue.deadLetterSources.length || Boolean(running)} onClick={() => router.push(page(queue.name, "redrive"))}>
                  Start DLQ redrive
                </Button>
              </SpaceBetween>
            }
          >
            Dead-letter queue redrive tasks
          </Header>
        }
        columnDefinitions={[
          { id: "status", header: "Status", cell: (x) => taskStatus(x.status) },
          { id: "destination", header: "Destination", cell: (x) => x.destinationArn ?? "Source queue(s)" },
          { id: "moved", header: "Messages moved", cell: (x) => `${x.moved}${x.toMove !== undefined ? ` of ${x.toMove}` : ""}` },
          { id: "velocity", header: "Velocity", cell: (x) => (x.maxPerSecond ? `${x.maxPerSecond} messages/second` : "System optimized") },
          { id: "started", header: "Started", cell: (x) => formatDate(x.startedAt) },
          { id: "failure", header: "Failure reason", cell: (x) => x.failureReason ?? "-" },
        ]}
        empty={empty(queue.deadLetterSources.length ? "No redrive tasks" : "No redrive tasks: this queue isn't a dead-letter queue for any source queue.")}
      />
      <ConfirmModal
        visible={Boolean(cancelling)}
        title="Cancel DLQ redrive"
        confirmLabel="Cancel DLQ redrive"
        onDismiss={() => setCancelling(null)}
        onConfirm={async () => {
          const done = await run(() => api(`${queuePath(queue.name, "redrive")}?handle=${encodeURIComponent(cancelling!.taskHandle ?? "")}`, { method: "DELETE" }), "The DLQ redrive was cancelled.");
          if (done.ok) {
            setCancelling(null);
            await Promise.all([mutate(), refreshQueues(queue.name)]);
          }
        }}
      >
        <Box>Messages already moved stay in their destination; the rest stay in this queue.</Box>
      </ConfirmModal>
    </>
  );
}
