"use client";

import { Suspense, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Tabs from "@cloudscape-design/components/tabs";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { DeleteQueueModal, PurgeQueueModal, queueCrumbs, useQueue } from "@/components/sqs";
import { AccessPolicyTab, DeadLetterTab, EncryptionTab, MonitoringTab, RedriveTasksTab, SubscriptionsTab, TaggingTab, TriggersTab } from "@/components/sqs-tabs";
import { formatDate } from "@/lib/format";
import { durationLabel, queueHref, queueNameOf } from "@/lib/sqs";

export default function QueuePage() {
  return (
    <Suspense>
      <Queue />
    </Suspense>
  );
}

function Queue() {
  const { queue: raw } = useParams<{ queue: string }>();
  const name = decodeURIComponent(raw);
  const params = useSearchParams();
  const router = useRouter();
  const [tab, setTab] = useState(params.get("tab") ?? "subscriptions");
  const [modal, setModal] = useState<"delete" | "purge" | null>(null);
  const { data: queue, error, isLoading, mutate } = useQueue(name);
  useBreadcrumbs(queueCrumbs(name));
  if (isLoading) return <StatusIndicator type="loading">Loading queue</StatusIndicator>;
  if (error || !queue) return <Alert type="error" header="Couldn't load the queue">{error?.message}</Alert>;
  const a = queue.attributes;
  const go = (p: string) => router.push(`/sqs/queues/${encodeURIComponent(name)}/${p}`);
  let dlq: string | undefined;
  try {
    dlq = a.RedrivePolicy ? JSON.parse(a.RedrivePolicy).deadLetterTargetArn : undefined;
  } catch {
    dlq = undefined;
  }
  let redriveAllow = "-";
  try {
    const r = a.RedriveAllowPolicy ? JSON.parse(a.RedriveAllowPolicy) : null;
    redriveAllow = !r ? "-" : r.redrivePermission === "byQueue" ? `By queue (${(r.sourceQueueArns ?? []).length})` : r.redrivePermission === "denyAll" ? "Deny all" : "Allow all";
  } catch {
    redriveAllow = "-";
  }
  const fifo = queue.type === "fifo";
  const props = { queue };
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={() => go("edit")}>Edit</Button>
            <Button onClick={() => setModal("delete")}>Delete</Button>
            <Button onClick={() => setModal("purge")}>Purge</Button>
            {queue.deadLetterSources.length > 0 && <Button onClick={() => go("redrive")}>Start DLQ redrive</Button>}
            <Button variant="primary" onClick={() => go("send-receive")}>
              Send and receive messages
            </Button>
          </SpaceBetween>
        }
      >
        {name}
      </Header>
      <Container header={<Header variant="h2">Details</Header>}>
        <SpaceBetween size="l">
          <ColumnLayout columns={3} variant="text-grid">
            <Field label="Name">{name}</Field>
            <Field label="Type">{fifo ? "FIFO" : "Standard"}</Field>
            <Field label="ARN">{queue.arn}</Field>
            <Field label="Encryption">{queue.encryption === "SSE-KMS" ? "AWS KMS key (SSE-KMS)" : queue.encryption === "SSE-SQS" ? "Amazon SQS key (SSE-SQS)" : "Disabled"}</Field>
            <Field label="URL">{queue.url}</Field>
            <Field label="Dead-letter queue">{dlq ? <ConsoleLink href={queueHref(queueNameOf(dlq))}>{queueNameOf(dlq)}</ConsoleLink> : "-"}</Field>
          </ColumnLayout>
          <ExpandableSection headerText="More">
            <ColumnLayout columns={3} variant="text-grid">
              <Field label="Created">{formatDate(queue.createdAt)}</Field>
              <Field label="Last updated">{a.LastModifiedTimestamp ? formatDate(new Date(Number(a.LastModifiedTimestamp) * 1000).toISOString()) : "-"}</Field>
              <Field label="Maximum message size">{Math.round(Number(a.MaximumMessageSize ?? 1048576) / 1024)} KiB</Field>
              <Field label="Message retention period">{durationLabel(Number(a.MessageRetentionPeriod))}</Field>
              <Field label="Default visibility timeout">{durationLabel(Number(a.VisibilityTimeout))}</Field>
              <Field label="Delivery delay">{durationLabel(Number(a.DelaySeconds))}</Field>
              <Field label="Receive message wait time">{durationLabel(Number(a.ReceiveMessageWaitTimeSeconds))}</Field>
              <Field label="Messages available">{queue.available}</Field>
              <Field label="Messages in flight">{queue.inFlight}</Field>
              <Field label="Messages delayed">{queue.delayed}</Field>
              <Field label="Redrive allow policy">{redriveAllow}</Field>
              {fifo && <Field label="Content-based deduplication">{queue.contentBasedDeduplication ? "Enabled" : "Disabled"}</Field>}
              {fifo && <Field label="High throughput FIFO">{a.DeduplicationScope === "messageGroup" && a.FifoThroughputLimit === "perMessageGroupId" ? "Enabled" : "Disabled"}</Field>}
              {fifo && <Field label="Deduplication scope">{a.DeduplicationScope === "messageGroup" ? "Message group" : "Queue"}</Field>}
              {fifo && <Field label="FIFO throughput limit">{a.FifoThroughputLimit === "perMessageGroupId" ? "Per message group ID" : "Per queue"}</Field>}
            </ColumnLayout>
          </ExpandableSection>
        </SpaceBetween>
      </Container>
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          { id: "subscriptions", label: "SNS subscriptions", content: <SubscriptionsTab {...props} /> },
          { id: "triggers", label: "Lambda triggers", content: <TriggersTab {...props} /> },
          { id: "dlq", label: "Dead-letter queue", content: <DeadLetterTab {...props} /> },
          { id: "monitoring", label: "Monitoring", content: <MonitoringTab {...props} /> },
          { id: "tagging", label: "Tagging", content: <TaggingTab {...props} /> },
          { id: "policy", label: "Access policy", content: <AccessPolicyTab {...props} /> },
          { id: "encryption", label: "Encryption", content: <EncryptionTab {...props} /> },
          { id: "redrive", label: "Dead-letter queue redrive tasks", content: <RedriveTasksTab {...props} /> },
        ]}
      />
      {modal === "delete" && <DeleteQueueModal queue={queue} onDismiss={() => setModal(null)} onDeleted={() => router.push("/sqs")} />}
      {modal === "purge" && (
        <PurgeQueueModal
          queue={queue}
          onDismiss={() => setModal(null)}
          onDone={() => {
            setModal(null);
            void mutate();
          }}
        />
      )}
    </SpaceBetween>
  );
}
