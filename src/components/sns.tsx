"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Autosuggest from "@cloudscape-design/components/autosuggest";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Textarea from "@cloudscape-design/components/textarea";
import Tiles from "@cloudscape-design/components/tiles";
import Toggle from "@cloudscape-design/components/toggle";
import CodeBlock from "@/components/CodeBlock";
import CodeEditor from "@/components/CodeEditor";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { invalidate, useApi, useInstance } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import {
  BACKOFF_FUNCTIONS,
  basicTopicPolicy,
  CONFIRMED_BY_ENDPOINT,
  CONTENT_TYPES,
  LOGGING_PROTOCOLS,
  PROTOCOLS,
  protocolLabel,
  RAW_PROTOCOLS,
  subscriptionHref,
  subscriptionKey,
  topicArn,
  topicHref,
  topicNameOf,
  type DeliveryForm,
  type Protocol,
  type PublishWho,
  type SubscribeWho,
  type SubscriptionForm,
  type SubscriptionSummary,
  type TopicDetails,
  type TopicForm,
  type TopicSummary,
} from "@/lib/sns";

// ---------- Data ----------

export const topicPath = (name: string, part?: string) => `/api/sns/topics/${encodeURIComponent(name)}${part ? `/${part}` : ""}`;
export const subscriptionPath = (arn: string) => `/api/sns/subscriptions/${encodeURIComponent(arn)}`;
export const subscriptionsPath = (topic?: string) => `/api/sns/subscriptions${topic ? `?topic=${encodeURIComponent(topic)}` : ""}`;

export function useTopic(name: string | null) {
  return useApi<TopicDetails>(name ? topicPath(name) : null);
}

/** Marks topics and subscriptions (all lists, and the topic's own data) as stale after a change. */
export async function refreshSns(topic?: string) {
  await Promise.all([invalidate("/api/sns/topics"), invalidate("/api/sns/subscriptions"), invalidate("/api/sqs/topics"), topic ? invalidate(topicPath(topic)) : Promise.resolve()]);
}

export function topicCrumbs(name?: string, page?: { text: string; href: string }) {
  return [
    { text: "Amazon SNS", href: "/sns" },
    { text: "Topics", href: "/sns" },
    ...(name ? [{ text: name, href: topicHref(name) }] : []),
    ...(page ? [page] : []),
  ];
}

export function subscriptionCrumbs(arn?: string, page?: { text: string; href: string }) {
  return [
    { text: "Amazon SNS", href: "/sns" },
    { text: "Subscriptions", href: "/sns/subscriptions" },
    ...(arn ? [{ text: arn.split(":").pop()!, href: subscriptionHref(arn) }] : []),
    ...(page ? [page] : []),
  ];
}

// ---------- Dialogs ----------

export function DeleteTopicModal({ topic, onDismiss, onDeleted }: { topic: TopicSummary; onDismiss: () => void; onDeleted: () => void }) {
  const run = useAction();
  return (
    <ConfirmModal
      visible
      title="Delete topic"
      confirmLabel="Delete"
      confirmPhrase="delete me"
      onDismiss={onDismiss}
      onConfirm={async () => {
        const done = await run(() => api(topicPath(topic.name), { method: "DELETE" }), `Topic ${topic.name} deleted successfully.`);
        if (done.ok) {
          await refreshSns();
          onDeleted();
        }
      }}
    >
      <Box>
        The topic <b>{topic.name}</b> and all its subscriptions will be deleted. You can&apos;t undo this.
      </Box>
    </ConfirmModal>
  );
}

function ConfirmSubscriptionModal({ onDismiss, onDone }: { onDismiss: () => void; onDone: () => void }) {
  const run = useAction();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  return (
    <Modal
      visible
      header="Confirm subscription"
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={!url.trim()}
              onClick={async () => {
                setBusy(true);
                const done = await run(() => api("/api/sns/subscriptions/confirm", { method: "POST", body: JSON.stringify({ url }) }), "The subscription was confirmed.", { inlineError: true });
                setBusy(false);
                if (done.ok) onDone();
                else setError(done.error);
              }}
            >
              Confirm subscription
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <FormField label="Confirmation URL" description="The SubscribeURL from the confirmation message the endpoint received.">
          <Input value={url} placeholder="https://sns.us-east-1.amazonaws.com/?Action=ConfirmSubscription&TopicArn=...&Token=..." onChange={({ detail }) => setUrl(detail.value)} />
        </FormField>
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}

/** Shown where pending subscriptions appear: in the emulator they can't be confirmed. */
export function PendingNote() {
  return (
    <Alert type="info" header="Pending subscriptions in the emulator">
      The emulator doesn&apos;t deliver to HTTP/S or email endpoints, so their confirmation messages never arrive and these subscriptions stay pending. Amazon SNS deletes subscriptions that aren&apos;t
      confirmed within 48 hours. Amazon SQS, AWS Lambda and SMS subscriptions don&apos;t need confirming.
    </Alert>
  );
}

// ---------- Subscriptions table (Subscriptions page and the topic's Subscriptions tab) ----------

export function SubscriptionsTable({ topic, variant }: { topic?: TopicDetails; variant: "full-page" | "container" }) {
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ subscriptions: SubscriptionSummary[] }>(subscriptionsPath(topic?.name));
  const [selected, setSelected] = useState<SubscriptionSummary[]>([]);
  const [modal, setModal] = useState<"delete" | "confirm" | null>(null);
  const [filter, setFilter] = useState("");
  const s = selected[0];
  const pending = s?.status === "Pending confirmation";
  const all = data?.subscriptions ?? [];
  const items = all.filter((x) => !filter || [x.id, x.endpoint, x.protocol, x.topicArn].some((v) => v.toLowerCase().includes(filter.toLowerCase())));
  const create = () => router.push(`/sns/create-subscription${topic ? `?topic=${encodeURIComponent(topic.arn)}` : ""}`);
  const done = async () => {
    setModal(null);
    setSelected([]);
    await Promise.all([mutate(), refreshSns(topic?.name)]);
  };
  return (
    <SpaceBetween size="m">
      {all.some((x) => x.status === "Pending confirmation") && <PendingNote />}
      <Table
        variant={variant}
        loading={isLoading}
        loadingText="Loading subscriptions"
        items={items}
        trackBy={subscriptionKey}
        wrapLines
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        filter={<Input type="search" value={filter} placeholder="Search" ariaLabel="Search subscriptions" onChange={({ detail }) => setFilter(detail.value)} />}
        header={
          <Header
            variant={variant === "full-page" ? "awsui-h1-sticky" : "h2"}
            counter={`(${all.length})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!s || pending} onClick={() => router.push(`${subscriptionHref(s.arn)}/edit`)}>
                  Edit
                </Button>
                <Button disabled={!s || pending} onClick={() => setModal("delete")}>
                  Delete
                </Button>
                <Button
                  disabled={!s || !pending || !CONFIRMED_BY_ENDPOINT.includes(s.protocol)}
                  onClick={() =>
                    run(
                      () => api("/api/sns/subscriptions/request-confirmation", { method: "POST", body: JSON.stringify({ topicArn: s.topicArn, protocol: s.protocol, endpoint: s.endpoint }) }),
                      `A confirmation message was requested for ${s.endpoint}.`,
                    )
                  }
                >
                  Request confirmation
                </Button>
                <Button disabled={!s || !pending} onClick={() => setModal("confirm")}>
                  Confirm subscription
                </Button>
                <Button variant="primary" onClick={create}>
                  Create subscription
                </Button>
              </SpaceBetween>
            }
          >
            Subscriptions
          </Header>
        }
        columnDefinitions={[
          { id: "id", header: "ID", cell: (x) => (x.status === "Confirmed" ? <ConsoleLink href={subscriptionHref(x.arn)}>{x.id}</ConsoleLink> : x.id) },
          { id: "endpoint", header: "Endpoint", cell: (x) => x.endpoint },
          {
            id: "status",
            header: "Status",
            cell: (x) => <StatusIndicator type={x.status === "Confirmed" ? "success" : "pending"}>{x.status}</StatusIndicator>,
          },
          { id: "protocol", header: "Protocol", cell: (x) => protocolLabel(x.protocol) },
          ...(topic ? [] : [{ id: "topic", header: "Topic", cell: (x: SubscriptionSummary) => <ConsoleLink href={topicHref(topicNameOf(x.topicArn))}>{topicNameOf(x.topicArn)}</ConsoleLink> }]),
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No subscriptions found</b>
              <Box color="inherit">{topic ? "This topic has no subscriptions." : "You don't have any subscriptions."}</Box>
              <Button onClick={create}>Create subscription</Button>
            </SpaceBetween>
          </Box>
        }
      />
      {modal === "delete" && s && (
        <ConfirmModal
          visible
          title="Delete subscription"
          confirmLabel="Delete"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const r = await run(() => api(subscriptionPath(s.arn), { method: "DELETE" }), `Subscription ${s.id} deleted successfully.`);
            if (r.ok) await done();
          }}
        >
          <Box>
            The subscription <b>{s.id}</b> will be deleted, and {s.endpoint} will stop receiving messages from {topicNameOf(s.topicArn)}.
          </Box>
        </ConfirmModal>
      )}
      {modal === "confirm" && <ConfirmSubscriptionModal onDismiss={() => setModal(null)} onDone={done} />}
    </SpaceBetween>
  );
}

// ---------- The create / edit topic form ----------

function PrincipalsField({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return <Textarea value={value} rows={2} ariaLabel={label} placeholder="111122223333, arn:aws:iam::111122223333:role/my-role" onChange={({ detail }) => onChange(detail.value)} />;
}

function NumberField({ label, description, value, onChange, unit }: { label: string; description?: string; value: string; onChange: (v: string) => void; unit?: string }) {
  return (
    <FormField label={label} description={description} secondaryControl={unit ? <Box padding={{ top: "xs" }}>{unit}</Box> : undefined}>
      <Input type="number" value={value} onChange={({ detail }) => onChange(detail.value)} />
    </FormField>
  );
}

function DeliveryFields({ d, set }: { d: DeliveryForm; set: (d: DeliveryForm) => void }) {
  const field = (k: keyof DeliveryForm) => (v: string) => set({ ...d, [k]: v });
  return (
    <SpaceBetween size="l">
      <ColumnLayout columns={3}>
        <NumberField label="Number of retries" description="Up to 100." value={d.retries} onChange={field("retries")} />
        <NumberField label="Retries without delay" value={d.noDelayRetries} onChange={field("noDelayRetries")} />
        <NumberField label="Minimum delay" description="1 second up to the maximum delay." value={d.minDelay} onChange={field("minDelay")} unit="seconds" />
        <NumberField label="Minimum delay retries" value={d.minDelayRetries} onChange={field("minDelayRetries")} />
        <NumberField label="Maximum delay" description="Up to 3,600 seconds." value={d.maxDelay} onChange={field("maxDelay")} unit="seconds" />
        <NumberField label="Maximum delay retries" value={d.maxDelayRetries} onChange={field("maxDelayRetries")} />
        <NumberField label="Maximum receive rate - optional" description="Deliveries per second to each subscription." value={d.maxReceiveRate} onChange={field("maxReceiveRate")} unit="per second" />
        <FormField label="Retry-backoff function">
          <Select
            selectedOption={{ value: d.backoff, label: d.backoff.charAt(0).toUpperCase() + d.backoff.slice(1) }}
            options={BACKOFF_FUNCTIONS.map((b) => ({ value: b, label: b.charAt(0).toUpperCase() + b.slice(1) }))}
            onChange={({ detail }) => set({ ...d, backoff: detail.selectedOption.value as DeliveryForm["backoff"] })}
          />
        </FormField>
        <FormField label="Content type" description="The Content-Type header of each notification.">
          <Select selectedOption={{ value: d.contentType, label: d.contentType }} options={CONTENT_TYPES.map((c) => ({ value: c, label: c }))} onChange={({ detail }) => set({ ...d, contentType: detail.selectedOption.value! })} />
        </FormField>
      </ColumnLayout>
      <Checkbox checked={d.overrideSubscriptions} onChange={({ detail }) => set({ ...d, overrideSubscriptions: detail.checked })} description="Use this policy for every HTTP/S subscription, even one with its own delivery policy.">
        Override subscription policy
      </Checkbox>
    </SpaceBetween>
  );
}

function RoleSelect({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const { data, isLoading } = useApi<{ roles: { name: string; arn: string }[] }>("/api/iam/roles");
  const options = (data?.roles ?? []).map((r) => ({ value: r.arn, label: r.name, description: r.arn }));
  return (
    <FormField label={label}>
      <Select
        placeholder="Choose a role"
        empty="No roles"
        filteringType="auto"
        statusType={isLoading ? "loading" : "finished"}
        selectedOption={options.find((o) => o.value === value) ?? (value ? { value, label: value } : null)}
        options={options}
        onChange={({ detail }) => onChange(detail.selectedOption.value!)}
      />
    </FormField>
  );
}

/** The sections of Create topic and Edit topic, in the console's order. */
export function TopicFormSections({ form: f, set, creating }: { form: TopicForm; set: (f: TopicForm) => void; creating: boolean }) {
  const { region } = useInstance();
  const keys = useApi<{ keys: { id: string; arn: string; alias?: string }[] }>(f.encryption ? "/api/dynamodb/resources?type=kms" : null);
  const fifo = f.type === "fifo";
  const arn = topicArn(f.name || "topic-name", region);
  const keyOptions = [
    { value: "alias/aws/sns", label: "(Default) alias/aws/sns", description: "The AWS managed key for Amazon SNS" },
    ...(keys.data?.keys ?? []).map((k) => ({ value: k.alias ? `alias/${k.alias.replace(/^alias\//, "")}` : k.arn, label: k.alias ?? k.id, description: k.arn })),
  ];
  const publishItems: { value: PublishWho; label: string; description?: string }[] = [
    { value: "owner", label: "Only the topic owner", description: "Only the owner of the topic can publish to it." },
    { value: "everyone", label: "Everybody", description: "Anyone can publish to the topic." },
    { value: "specified", label: "Only the specified AWS accounts", description: "Account IDs, user ARNs and role ARNs, separated by commas." },
  ];
  const subscribeItems: { value: SubscribeWho; label: string; description?: string }[] = [
    { value: "owner", label: "Only the topic owner", description: "Only the owner of the topic can subscribe to it." },
    { value: "everyone", label: "Everybody", description: "Anyone can subscribe to the topic." },
    { value: "endpoints", label: "Only requesters with certain endpoints", description: "Endpoints that match these patterns, separated by commas (for example *@example.com)." },
    { value: "specified", label: "Only the specified AWS accounts", description: "Account IDs, user ARNs and role ARNs, separated by commas." },
  ];
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Details</Header>}>
        <SpaceBetween size="l">
          {creating && (
            <>
              <FormField label="Type" description="You can't change the topic type after you create a topic.">
                <Tiles
                  value={f.type}
                  onChange={({ detail }) => {
                    const type = detail.value as TopicForm["type"];
                    const base = f.name.replace(/\.fifo$/, "");
                    set({ ...f, type, name: type === "fifo" ? (base ? `${base}.fifo` : "") : base });
                  }}
                  items={[
                    { value: "fifo", label: "FIFO (first-in, first-out)", description: "Strictly preserved message ordering, exactly-once delivery. Subscribing protocols: Amazon SQS." },
                    {
                      value: "standard",
                      label: "Standard",
                      description: "Best-effort message ordering, at-least-once delivery, highest throughput. Subscribing protocols: Amazon SQS, AWS Lambda, Amazon Data Firehose, HTTP/S, SMS, email and mobile application endpoints.",
                    },
                  ]}
                />
              </FormField>
              <FormField label="Name" constraintText={`Up to 256 characters: letters, numbers, hyphens (-) and underscores (_).${fifo ? " A FIFO topic name must end with .fifo." : ""}`}>
                <Input value={f.name} placeholder={fifo ? "MyTopic.fifo" : "MyTopic"} onChange={({ detail }) => set({ ...f, name: detail.value })} />
              </FormField>
            </>
          )}
          <FormField label="Display name - optional" description="Used as the sender name of SMS messages and in email notifications." constraintText="Up to 100 characters.">
            <Input value={f.displayName} placeholder="My Topic" onChange={({ detail }) => set({ ...f, displayName: detail.value })} />
          </FormField>
          {fifo && (
            <SpaceBetween size="l">
              <Checkbox checked={f.contentBasedDeduplication} onChange={({ detail }) => set({ ...f, contentBasedDeduplication: detail.checked })} description="Use a hash of the message body as the deduplication ID, so publishers don't have to provide one.">
                Content-based message deduplication
              </Checkbox>
              <FormField label="FIFO throughput scope" description="Message group allows higher throughput, with ordering and deduplication per message group.">
                <RadioGroup
                  value={f.throughputScope}
                  onChange={({ detail }) => set({ ...f, throughputScope: detail.value as TopicForm["throughputScope"] })}
                  items={[
                    { value: "Topic", label: "Topic" },
                    { value: "MessageGroup", label: "Message group" },
                  ]}
                />
              </FormField>
            </SpaceBetween>
          )}
        </SpaceBetween>
      </Container>
      <ExpandableSection variant="container" headerText="Encryption - optional" headerDescription="Amazon SNS encrypts the messages it stores with an AWS KMS key." defaultExpanded={f.encryption}>
        <SpaceBetween size="l">
          <Toggle checked={f.encryption} onChange={({ detail }) => set({ ...f, encryption: detail.checked })}>
            Enable encryption
          </Toggle>
          {f.encryption && (
            <FormField label="AWS KMS key">
              <Select
                ariaLabel="AWS KMS key"
                statusType={keys.isLoading ? "loading" : "finished"}
                selectedOption={keyOptions.find((o) => o.value === f.kmsKey) ?? { value: f.kmsKey, label: f.kmsKey }}
                options={keyOptions}
                onChange={({ detail }) => set({ ...f, kmsKey: detail.selectedOption.value! })}
              />
            </FormField>
          )}
        </SpaceBetween>
      </ExpandableSection>
      <ExpandableSection variant="container" headerText="Access policy - optional" headerDescription="Who can publish messages to the topic and who can subscribe to it. By default, only the topic owner can." defaultExpanded={f.policyMode === "advanced" || f.publish.who !== "owner" || f.subscribe.who !== "owner"}>
        <SpaceBetween size="l">
          <FormField label="Choose method">
            <RadioGroup
              value={f.policyMode}
              onChange={({ detail }) => {
                const mode = detail.value as TopicForm["policyMode"];
                set({ ...f, policyMode: mode, policyJson: mode === "advanced" && !f.policyJson ? basicTopicPolicy(f, arn) : f.policyJson });
              }}
              items={[
                { value: "basic", label: "Basic", description: "Choose who can publish and subscribe." },
                { value: "advanced", label: "Advanced", description: "Write the access policy as JSON." },
              ]}
            />
          </FormField>
          {f.policyMode === "basic" ? (
            <SpaceBetween size="l">
              <FormField label="Publishers" description="Who can publish messages to the topic.">
                <SpaceBetween size="xs">
                  <RadioGroup value={f.publish.who} onChange={({ detail }) => set({ ...f, publish: { ...f.publish, who: detail.value as PublishWho } })} items={publishItems} />
                  {f.publish.who === "specified" && <PrincipalsField label="Publishers: principals" value={f.publish.principals} onChange={(principals) => set({ ...f, publish: { ...f.publish, principals } })} />}
                </SpaceBetween>
              </FormField>
              <FormField label="Subscribers" description="Who can subscribe to the topic.">
                <SpaceBetween size="xs">
                  <RadioGroup value={f.subscribe.who} onChange={({ detail }) => set({ ...f, subscribe: { ...f.subscribe, who: detail.value as SubscribeWho } })} items={subscribeItems} />
                  {f.subscribe.who === "specified" && <PrincipalsField label="Subscribers: principals" value={f.subscribe.principals} onChange={(principals) => set({ ...f, subscribe: { ...f.subscribe, principals } })} />}
                  {f.subscribe.who === "endpoints" && (
                    <Textarea value={f.subscribe.endpoints} rows={2} ariaLabel="Subscribers: endpoints" placeholder="*@example.com, https://example.com/*" onChange={({ detail }) => set({ ...f, subscribe: { ...f.subscribe, endpoints: detail.value } })} />
                  )}
                </SpaceBetween>
              </FormField>
              <CodeBlock label="JSON preview" code={basicTopicPolicy(f, arn)} />
            </SpaceBetween>
          ) : (
            <CodeEditor ariaLabel="Access policy" value={f.policyJson} onChange={(policyJson) => set({ ...f, policyJson })} rows={16} />
          )}
        </SpaceBetween>
      </ExpandableSection>
      <ExpandableSection variant="container" headerText="Delivery policy (HTTP/S) - optional" headerDescription="How Amazon SNS retries deliveries to HTTP/S endpoints that fail. Other protocols use fixed policies.">
        <DeliveryFields d={f.delivery} set={(delivery) => set({ ...f, delivery })} />
      </ExpandableSection>
      <ExpandableSection variant="container" headerText="Delivery status logging - optional" headerDescription="Log successful and failed deliveries to CloudWatch Logs, for these protocols." defaultExpanded={f.logging.protocols.length > 0}>
        <SpaceBetween size="l">
          <FormField label="Log delivery status for these protocols">
            <SpaceBetween size="xxs">
              {LOGGING_PROTOCOLS.map((p) => (
                <Checkbox
                  key={p.id}
                  checked={f.logging.protocols.includes(p.id)}
                  onChange={({ detail }) => set({ ...f, logging: { ...f.logging, protocols: detail.checked ? [...f.logging.protocols, p.id] : f.logging.protocols.filter((x) => x !== p.id) } })}
                >
                  {p.label}
                </Checkbox>
              ))}
            </SpaceBetween>
          </FormField>
          {f.logging.protocols.length > 0 && (
            <SpaceBetween size="l">
              <NumberField label="Success sample rate - optional" description="The share of successful deliveries to log, 0 to 100." value={f.logging.sampleRate} onChange={(sampleRate) => set({ ...f, logging: { ...f.logging, sampleRate } })} unit="%" />
              <ColumnLayout columns={2}>
                <RoleSelect label="IAM role for successful deliveries" value={f.logging.successRole} onChange={(successRole) => set({ ...f, logging: { ...f.logging, successRole } })} />
                <RoleSelect label="IAM role for failed deliveries" value={f.logging.failureRole} onChange={(failureRole) => set({ ...f, logging: { ...f.logging, failureRole } })} />
              </ColumnLayout>
            </SpaceBetween>
          )}
        </SpaceBetween>
      </ExpandableSection>
      <ExpandableSection variant="container" headerText="Tags - optional" headerDescription="Labels for the topic: a key and an optional value each." defaultExpanded={f.tags.length > 0}>
        <S3TagsEditor tags={f.tags} onChange={(tags) => set({ ...f, tags })} max={50} />
      </ExpandableSection>
      <ExpandableSection variant="container" headerText="Active tracing - optional" headerDescription="Send trace data for messages published to the topic to AWS X-Ray." defaultExpanded={f.tracing}>
        <Toggle checked={f.tracing} onChange={({ detail }) => set({ ...f, tracing: detail.checked })}>
          Use active tracing
        </Toggle>
      </ExpandableSection>
      {fifo && (
        <ExpandableSection variant="container" headerText="Archive policy - optional" headerDescription="Keep published messages so subscriptions can replay them." defaultExpanded={f.archive.enabled}>
          <SpaceBetween size="l">
            <Toggle checked={f.archive.enabled} onChange={({ detail }) => set({ ...f, archive: { ...f.archive, enabled: detail.checked } })}>
              Enable message archive
            </Toggle>
            {f.archive.enabled && (
              <NumberField label="Retention period" description="How long messages are kept, 1 to 365 days." value={f.archive.days} onChange={(days) => set({ ...f, archive: { ...f.archive, days } })} unit="days" />
            )}
          </SpaceBetween>
        </ExpandableSection>
      )}
    </SpaceBetween>
  );
}

// ---------- The create / edit subscription form ----------

function ArnSuggest({ label, value, onChange, options, loading, placeholder }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label?: string }[]; loading: boolean; placeholder: string }) {
  return (
    <Autosuggest
      ariaLabel={label}
      value={value}
      placeholder={placeholder}
      options={options}
      statusType={loading ? "loading" : "finished"}
      enteredTextLabel={(v) => `Use: "${v}"`}
      empty="No matches"
      onChange={({ detail }) => onChange(detail.value)}
    />
  );
}

function EndpointField({ f, set }: { f: SubscriptionForm; set: (f: SubscriptionForm) => void }) {
  const queues = useApi<{ queues: { name: string; arn: string; type: string }[] }>(f.protocol === "sqs" ? "/api/sqs/queues" : null);
  const functions = useApi<{ functions: { name: string; arn: string }[] }>(f.protocol === "lambda" ? "/api/lambda/functions" : null);
  const fifo = f.topicArn.endsWith(".fifo");
  const endpoint = (v: string) => set({ ...f, endpoint: v });
  switch (f.protocol) {
    case "sqs":
      return (
        <FormField label="Endpoint" description={`An Amazon SQS ${fifo ? "FIFO " : ""}queue that receives the topic's messages.`}>
          <ArnSuggest
            label="Endpoint"
            value={f.endpoint}
            onChange={endpoint}
            loading={queues.isLoading}
            placeholder="arn:aws:sqs:region:account:queue-name"
            options={(queues.data?.queues ?? []).filter((q) => (q.type === "fifo") === fifo).map((q) => ({ value: q.arn, label: q.arn }))}
          />
        </FormField>
      );
    case "lambda":
      return (
        <FormField label="Endpoint" description="A Lambda function that's invoked with each message.">
          <ArnSuggest label="Endpoint" value={f.endpoint} onChange={endpoint} loading={functions.isLoading} placeholder="arn:aws:lambda:region:account:function:name" options={(functions.data?.functions ?? []).map((x) => ({ value: x.arn, label: x.arn }))} />
        </FormField>
      );
    default: {
      const hint: Record<string, [string, string]> = {
        firehose: ["The ARN of an Amazon Data Firehose stream.", "arn:aws:firehose:region:account:deliverystream/name"],
        email: ["An email address that receives the message text.", "name@example.com"],
        "email-json": ["An email address that receives the message as JSON.", "name@example.com"],
        http: ["A URL that receives each message in a POST request.", "http://www.example.com"],
        https: ["A URL that receives each message in a POST request.", "https://www.example.com"],
        application: ["The ARN of a platform application endpoint (a mobile device).", "arn:aws:sns:region:account:endpoint/GCM/app/id"],
        sms: ["A phone number in E.164 format.", "+12065550100"],
      };
      const [description, placeholder] = hint[f.protocol];
      return (
        <FormField label="Endpoint" description={description}>
          <Input value={f.endpoint} ariaLabel="Endpoint" placeholder={placeholder} onChange={({ detail }) => endpoint(detail.value)} />
        </FormField>
      );
    }
  }
}

/** The sections of Create subscription and Edit subscription. */
export function SubscriptionFormSections({ form: f, set, creating }: { form: SubscriptionForm; set: (f: SubscriptionForm) => void; creating: boolean }) {
  const topics = useApi<{ topics: TopicSummary[] }>(creating ? "/api/sns/topics" : null);
  const queues = useApi<{ queues: { name: string; arn: string; type: string }[] }>(f.dlq.enabled ? "/api/sqs/queues" : null);
  const fifo = f.topicArn.endsWith(".fifo");
  const protocols = fifo ? PROTOCOLS.filter((p) => p.value === "sqs") : PROTOCOLS;
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Details</Header>}>
        {creating ? (
          <SpaceBetween size="l">
            <FormField label="Topic ARN">
              <ArnSuggest
                label="Topic ARN"
                value={f.topicArn}
                onChange={(topicArn) => set({ ...f, topicArn, protocol: topicArn.endsWith(".fifo") ? "sqs" : f.protocol, endpoint: topicArn.endsWith(".fifo") !== fifo ? "" : f.endpoint })}
                loading={topics.isLoading}
                placeholder="arn:aws:sns:region:account:topic-name"
                options={(topics.data?.topics ?? []).map((t) => ({ value: t.arn, label: t.arn }))}
              />
            </FormField>
            <FormField label="Protocol" description="The type of endpoint to subscribe.">
              <Select
                placeholder="Select protocol"
                selectedOption={protocols.find((p) => p.value === f.protocol) ?? null}
                options={protocols.map((p) => ({ value: p.value, label: p.label }))}
                onChange={({ detail }) => set({ ...f, protocol: detail.selectedOption.value as Protocol, endpoint: "", rawDelivery: false })}
              />
            </FormField>
            <EndpointField f={f} set={set} />
            {f.protocol === "firehose" && (
              <FormField label="Subscription role ARN" description="A role that lets Amazon SNS write to the Firehose stream.">
                <Input value={f.firehoseRole} placeholder="arn:aws:iam::account:role/name" onChange={({ detail }) => set({ ...f, firehoseRole: detail.value })} />
              </FormField>
            )}
            {RAW_PROTOCOLS.includes(f.protocol) && (
              <Checkbox checked={f.rawDelivery} onChange={({ detail }) => set({ ...f, rawDelivery: detail.checked })} description="Deliver the message as it was published, without the JSON envelope Amazon SNS adds.">
                Enable raw message delivery
              </Checkbox>
            )}
            {f.protocol === "sqs" && (
              <Alert type="info">
                The queue&apos;s access policy must let this topic send it messages (sqs:SendMessage for sns.amazonaws.com), or nothing is delivered. In Amazon SQS, the queue&apos;s &quot;Subscribe to Amazon SNS
                topic&quot; action adds that statement for you.
              </Alert>
            )}
            {f.protocol === "lambda" && <Alert type="info">Creating the subscription also adds a statement to the function&apos;s resource-based policy that lets this topic invoke it.</Alert>}
            {CONFIRMED_BY_ENDPOINT.includes(f.protocol) && (
              <Alert type="info">
                The endpoint must confirm the subscription before it receives messages. The emulator doesn&apos;t deliver to HTTP/S or email endpoints, so this subscription will stay pending.
              </Alert>
            )}
          </SpaceBetween>
        ) : (
          <SpaceBetween size="l">
            <ColumnLayout columns={3} variant="text-grid">
              <div>
                <Box variant="awsui-key-label">Topic ARN</Box>
                <div>{f.topicArn}</div>
              </div>
              <div>
                <Box variant="awsui-key-label">Protocol</Box>
                <div>{protocolLabel(f.protocol)}</div>
              </div>
              <div>
                <Box variant="awsui-key-label">Endpoint</Box>
                <div>{f.endpoint}</div>
              </div>
            </ColumnLayout>
            {RAW_PROTOCOLS.includes(f.protocol) && (
              <Checkbox checked={f.rawDelivery} onChange={({ detail }) => set({ ...f, rawDelivery: detail.checked })} description="Deliver the message as it was published, without the JSON envelope Amazon SNS adds.">
                Enable raw message delivery
              </Checkbox>
            )}
          </SpaceBetween>
        )}
      </Container>
      <ExpandableSection variant="container" headerText="Subscription filter policy - optional" headerDescription="Only messages that match the filter policy are delivered to this endpoint." defaultExpanded={f.filter.enabled}>
        <SpaceBetween size="l">
          <Toggle checked={f.filter.enabled} onChange={({ detail }) => set({ ...f, filter: { ...f.filter, enabled: detail.checked, json: detail.checked && !f.filter.json ? '{\n  "color": ["red"]\n}' : f.filter.json } })}>
            Subscription filter policy
          </Toggle>
          {f.filter.enabled && (
            <SpaceBetween size="l">
              <FormField label="Filter policy scope">
                <RadioGroup
                  value={f.filter.scope}
                  onChange={({ detail }) => set({ ...f, filter: { ...f.filter, scope: detail.value as SubscriptionForm["filter"]["scope"] } })}
                  items={[
                    { value: "MessageAttributes", label: "Message attributes", description: "Match against the message's attributes." },
                    { value: "MessageBody", label: "Message body", description: "Match against the properties of a JSON message body." },
                  ]}
                />
              </FormField>
              <FormField label="JSON editor">
                <CodeEditor ariaLabel="Filter policy" value={f.filter.json} onChange={(json) => set({ ...f, filter: { ...f.filter, json } })} rows={10} />
              </FormField>
            </SpaceBetween>
          )}
        </SpaceBetween>
      </ExpandableSection>
      <ExpandableSection variant="container" headerText="Redrive policy (dead-letter queue) - optional" headerDescription="Messages that can't be delivered to the endpoint are sent to an Amazon SQS queue." defaultExpanded={f.dlq.enabled}>
        <SpaceBetween size="l">
          <Toggle checked={f.dlq.enabled} onChange={({ detail }) => set({ ...f, dlq: { ...f.dlq, enabled: detail.checked } })}>
            {f.dlq.enabled ? "Enabled" : "Disabled"}
          </Toggle>
          {f.dlq.enabled && (
            <SpaceBetween size="m">
              <FormField label="Dead-letter queue" description={`An Amazon SQS ${fifo ? "FIFO" : "standard"} queue.`}>
                <Select
                  placeholder="Choose a queue"
                  empty={`No ${fifo ? "FIFO" : "standard"} queues`}
                  filteringType="auto"
                  statusType={queues.isLoading ? "loading" : "finished"}
                  selectedOption={f.dlq.arn ? { value: f.dlq.arn, label: f.dlq.arn } : null}
                  options={(queues.data?.queues ?? []).filter((q) => (q.type === "fifo") === fifo).map((q) => ({ value: q.arn, label: q.arn }))}
                  onChange={({ detail }) => set({ ...f, dlq: { ...f.dlq, arn: detail.selectedOption.value! } })}
                />
              </FormField>
              <Alert type="info">The dead-letter queue&apos;s access policy must let Amazon SNS send it messages, like the subscribed queue&apos;s.</Alert>
            </SpaceBetween>
          )}
        </SpaceBetween>
      </ExpandableSection>
    </SpaceBetween>
  );
}
