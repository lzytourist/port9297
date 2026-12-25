"use client";

import { Suspense, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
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
import { useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { DeleteTopicModal, SubscriptionsTable, topicCrumbs, useTopic } from "@/components/sns";
import { deliveryFrom, LOGGING_PROTOCOLS, topicHref, type TopicDetails } from "@/lib/sns";

export default function TopicPage() {
  return (
    <Suspense>
      <Topic />
    </Suspense>
  );
}

const pretty = (json?: string) => {
  if (!json) return "";
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
};

function TabHeader({ title, description, name }: { title: string; description?: string; name: string }) {
  const router = useRouter();
  return (
    <Header variant="h2" description={description} actions={<Button onClick={() => router.push(`${topicHref(name)}/edit`)}>Edit</Button>}>
      {title}
    </Header>
  );
}

function Topic() {
  const name = decodeURIComponent(useParams<{ topic: string }>().topic);
  const params = useSearchParams();
  const router = useRouter();
  const [tab, setTab] = useState(params.get("tab") ?? "subscriptions");
  const [deleting, setDeleting] = useState(false);
  const { data: topic, error, isLoading } = useTopic(name);
  useBreadcrumbs(topicCrumbs(name));
  if (isLoading) return <StatusIndicator type="loading">Loading topic</StatusIndicator>;
  if (error || !topic) return <Alert type="error" header="Couldn't load the topic">{error?.message}</Alert>;
  const a = topic.attributes;
  const fifo = topic.type === "fifo";
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={() => router.push(`${topicHref(name)}/edit`)}>Edit</Button>
            <Button onClick={() => setDeleting(true)}>Delete</Button>
            <Button variant="primary" onClick={() => router.push(`/sns/topics/${encodeURIComponent(name)}/publish`)}>
              Publish message
            </Button>
          </SpaceBetween>
        }
      >
        {name}
      </Header>
      <Container header={<Header variant="h2">Details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Name">{name}</Field>
          <Field label="ARN">{topic.arn}</Field>
          <Field label="Type">{fifo ? "FIFO" : "Standard"}</Field>
          <Field label="Display name">{a.DisplayName || "-"}</Field>
          <Field label="Topic owner">{a.Owner ?? "-"}</Field>
          {fifo && <Field label="Content-based message deduplication">{a.ContentBasedDeduplication === "true" ? "Enabled" : "Disabled"}</Field>}
          {fifo && <Field label="FIFO throughput scope">{a.FifoThroughputScope === "MessageGroup" ? "Message group" : "Topic"}</Field>}
          <Field label="Active tracing">{a.TracingConfig === "Active" ? "Active" : "Pass through"}</Field>
        </ColumnLayout>
      </Container>
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          { id: "subscriptions", label: "Subscriptions", content: <SubscriptionsTable topic={topic} variant="container" /> },
          { id: "policy", label: "Access policy", content: <AccessPolicyTab topic={topic} /> },
          { id: "data-protection", label: "Data protection policy", content: <DataProtectionTab /> },
          { id: "delivery", label: "Delivery policy (HTTP/S)", content: <DeliveryTab topic={topic} /> },
          { id: "logging", label: "Delivery status logging", content: <LoggingTab topic={topic} /> },
          { id: "encryption", label: "Encryption", content: <EncryptionTab topic={topic} /> },
          { id: "tags", label: "Tags", content: <TagsTab topic={topic} /> },
          ...(fifo ? [{ id: "archive", label: "Archive policy", content: <ArchiveTab topic={topic} /> }] : []),
        ]}
      />
      {deleting && <DeleteTopicModal topic={topic} onDismiss={() => setDeleting(false)} onDeleted={() => router.push("/sns")} />}
    </SpaceBetween>
  );
}

function AccessPolicyTab({ topic }: { topic: TopicDetails }) {
  return (
    <Container header={<TabHeader name={topic.name} title="Access policy" description="Who can publish to and subscribe to the topic." />}>
      <CodeBlock label="Access policy" code={pretty(topic.attributes.Policy)} />
    </Container>
  );
}

function DataProtectionTab() {
  return (
    <Container header={<Header variant="h2" description="Find and protect sensitive data, such as personal information, in messages published to the topic.">Data protection policy</Header>}>
      <Alert type="info" header="Not supported by the emulator">
        The emulator doesn&apos;t support data protection policies: PutDataProtectionPolicy fails with InvalidAction. This topic has no data protection policy.
      </Alert>
    </Container>
  );
}

function DeliveryTab({ topic }: { topic: TopicDetails }) {
  const d = deliveryFrom(topic.attributes.EffectiveDeliveryPolicy);
  return (
    <Container header={<TabHeader name={topic.name} title="Delivery policy (HTTP/S)" description={topic.attributes.DeliveryPolicy ? "The topic's own delivery policy." : "The default delivery policy: the topic doesn't set its own."} />}>
      <SpaceBetween size="l">
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="Number of retries">{d.retries}</Field>
          <Field label="Retries without delay">{d.noDelayRetries}</Field>
          <Field label="Minimum delay">{d.minDelay} seconds</Field>
          <Field label="Minimum delay retries">{d.minDelayRetries}</Field>
          <Field label="Maximum delay">{d.maxDelay} seconds</Field>
          <Field label="Maximum delay retries">{d.maxDelayRetries}</Field>
          <Field label="Maximum receive rate">{d.maxReceiveRate ? `${d.maxReceiveRate} per second` : "-"}</Field>
          <Field label="Retry-backoff function">{d.backoff.charAt(0).toUpperCase() + d.backoff.slice(1)}</Field>
          <Field label="Override subscription policy">{d.overrideSubscriptions ? "Yes" : "No"}</Field>
          <Field label="Content type">{d.contentType}</Field>
        </ColumnLayout>
        <CodeBlock label="Effective delivery policy" code={pretty(topic.attributes.EffectiveDeliveryPolicy)} />
      </SpaceBetween>
    </Container>
  );
}

function LoggingTab({ topic }: { topic: TopicDetails }) {
  const a = topic.attributes;
  const rows = LOGGING_PROTOCOLS.filter((p) => a[`${p.id}SuccessFeedbackRoleArn`] || a[`${p.id}FailureFeedbackRoleArn`]).map((p) => ({
    protocol: p.label,
    success: a[`${p.id}SuccessFeedbackRoleArn`] || "-",
    failure: a[`${p.id}FailureFeedbackRoleArn`] || "-",
    rate: a[`${p.id}SuccessFeedbackSampleRate`] ? `${a[`${p.id}SuccessFeedbackSampleRate`]}%` : "-",
  }));
  return (
    <Table
      header={<TabHeader name={topic.name} title="Delivery status logging" description="Protocols whose delivery status is logged to CloudWatch Logs." />}
      items={rows}
      columnDefinitions={[
        { id: "protocol", header: "Protocol", cell: (r) => r.protocol },
        { id: "rate", header: "Success sample rate", cell: (r) => r.rate },
        { id: "success", header: "IAM role for successful deliveries", cell: (r) => r.success },
        { id: "failure", header: "IAM role for failed deliveries", cell: (r) => r.failure },
      ]}
      empty={<Box textAlign="center" color="inherit"><b>Delivery status logging isn&apos;t configured</b></Box>}
    />
  );
}

function EncryptionTab({ topic }: { topic: TopicDetails }) {
  const key = topic.attributes.KmsMasterKeyId;
  return (
    <Container header={<TabHeader name={topic.name} title="Encryption" />}>
      <ColumnLayout columns={2} variant="text-grid">
        <Field label="Encryption">{key ? "Enabled" : "Disabled"}</Field>
        <Field label="AWS KMS key">{key ?? "-"}</Field>
      </ColumnLayout>
    </Container>
  );
}

function TagsTab({ topic }: { topic: TopicDetails }) {
  return (
    <Table
      header={<TabHeader name={topic.name} title="Tags" />}
      items={topic.tags}
      columnDefinitions={[
        { id: "key", header: "Key", cell: (t) => t.key },
        { id: "value", header: "Value", cell: (t) => t.value || "-" },
      ]}
      empty={<Box textAlign="center" color="inherit"><b>No tags</b></Box>}
    />
  );
}

function ArchiveTab({ topic }: { topic: TopicDetails }) {
  let days = "";
  try {
    days = topic.attributes.ArchivePolicy ? (JSON.parse(topic.attributes.ArchivePolicy).MessageRetentionPeriod ?? "") : "";
  } catch {
    days = "";
  }
  return (
    <Container header={<TabHeader name={topic.name} title="Archive policy" description="Published messages kept so subscriptions can replay them." />}>
      <ColumnLayout columns={2} variant="text-grid">
        <Field label="Message archive">{days ? "Enabled" : "Disabled"}</Field>
        <Field label="Retention period">{days ? `${days} days` : "-"}</Field>
        {days && <Field label="Archiving since">{topic.attributes.BeginningArchiveTime ?? "-"}</Field>}
      </ColumnLayout>
    </Container>
  );
}
