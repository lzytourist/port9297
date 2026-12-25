"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Tabs from "@cloudscape-design/components/tabs";
import Box from "@cloudscape-design/components/box";
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { refreshSns, subscriptionCrumbs, subscriptionPath } from "@/components/sns";
import { api } from "@/lib/api";
import { queueHref, queueNameOf } from "@/lib/sqs";
import { protocolLabel, subscriptionHref, topicHref, topicNameOf, type SubscriptionDetails } from "@/lib/sns";

const pretty = (json?: string) => {
  try {
    return json ? JSON.stringify(JSON.parse(json), null, 2) : "";
  } catch {
    return json ?? "";
  }
};

export default function SubscriptionPage() {
  const arn = decodeURIComponent(useParams<{ arn: string }>().arn);
  const router = useRouter();
  const run = useAction();
  const [tab, setTab] = useState("filter");
  const [deleting, setDeleting] = useState(false);
  const { data: s, error, isLoading } = useApi<SubscriptionDetails>(subscriptionPath(arn));
  useBreadcrumbs(subscriptionCrumbs(arn));
  if (isLoading) return <StatusIndicator type="loading">Loading subscription</StatusIndicator>;
  if (error || !s) return <Alert type="error" header="Couldn't load the subscription">{error?.message}</Alert>;
  const a = s.attributes;
  let dlq = "";
  try {
    dlq = a.RedrivePolicy ? (JSON.parse(a.RedrivePolicy).deadLetterTargetArn ?? "") : "";
  } catch {
    dlq = "";
  }
  const edit = () => router.push(`${subscriptionHref(arn)}/edit`);
  const endpoint = s.protocol === "sqs" ? <ConsoleLink href={queueHref(queueNameOf(s.endpoint))}>{s.endpoint}</ConsoleLink> : s.endpoint;
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={edit}>Edit</Button>
            <Button disabled={s.status !== "Confirmed"} onClick={() => setDeleting(true)}>
              Delete
            </Button>
          </SpaceBetween>
        }
      >
        Subscription: {s.id}
      </Header>
      <Container header={<Header variant="h2">Details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="ARN">{arn}</Field>
          <Field label="Endpoint">{endpoint}</Field>
          <Field label="Topic">
            <ConsoleLink href={topicHref(topicNameOf(s.topicArn))}>{topicNameOf(s.topicArn)}</ConsoleLink>
          </Field>
          <Field label="Subscription principal">{a.SubscriptionPrincipal ?? "-"}</Field>
          <Field label="Status">
            <StatusIndicator type={s.status === "Confirmed" ? "success" : "pending"}>{s.status}</StatusIndicator>
          </Field>
          <Field label="Protocol">{protocolLabel(s.protocol)}</Field>
          {["sqs", "http", "https", "firehose"].includes(s.protocol) && <Field label="Raw message delivery">{a.RawMessageDelivery === "true" ? "Enabled" : "Disabled"}</Field>}
        </ColumnLayout>
      </Container>
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "filter",
            label: "Subscription filter policy",
            content: (
              <Container header={<Header variant="h2" actions={<Button onClick={edit}>Edit</Button>} description="Only messages that match are delivered to this endpoint.">Subscription filter policy</Header>}>
                {a.FilterPolicy ? (
                  <SpaceBetween size="m">
                    <Field label="Filter policy scope">{a.FilterPolicyScope === "MessageBody" ? "Message body" : "Message attributes"}</Field>
                    <CodeBlock label="Filter policy" code={pretty(a.FilterPolicy)} />
                  </SpaceBetween>
                ) : (
                  <Box color="text-body-secondary">No filter policy is configured: every message is delivered.</Box>
                )}
              </Container>
            ),
          },
          {
            id: "redrive",
            label: "Redrive policy (dead-letter queue)",
            content: (
              <Container header={<Header variant="h2" actions={<Button onClick={edit}>Edit</Button>} description="Messages that can't be delivered go to this queue.">Redrive policy (dead-letter queue)</Header>}>
                {dlq ? <Field label="Dead-letter queue">{<ConsoleLink href={queueHref(queueNameOf(dlq))}>{dlq}</ConsoleLink>}</Field> : <Box color="text-body-secondary">No dead-letter queue is configured.</Box>}
              </Container>
            ),
          },
        ]}
      />
      <ConfirmModal
        visible={deleting}
        title="Delete subscription"
        confirmLabel="Delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(() => api(subscriptionPath(arn), { method: "DELETE" }), `Subscription ${s.id} deleted successfully.`, { successPath: topicHref(topicNameOf(s.topicArn)) });
          if (done.ok) {
            await refreshSns(topicNameOf(s.topicArn));
            router.push(topicHref(topicNameOf(s.topicArn)));
          }
        }}
      >
        <Box>
          The subscription <b>{s.id}</b> will be deleted, and {s.endpoint} will stop receiving messages from {topicNameOf(s.topicArn)}.
        </Box>
      </ConfirmModal>
    </SpaceBetween>
  );
}
