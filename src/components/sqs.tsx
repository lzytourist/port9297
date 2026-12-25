"use client";

import { useState } from "react";
import Box from "@cloudscape-design/components/box";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import FormField from "@cloudscape-design/components/form-field";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Textarea from "@cloudscape-design/components/textarea";
import Tiles from "@cloudscape-design/components/tiles";
import Toggle from "@cloudscape-design/components/toggle";
import Checkbox from "@cloudscape-design/components/checkbox";
import CodeBlock from "@/components/CodeBlock";
import CodeEditor from "@/components/CodeEditor";
import ConfirmModal from "@/components/ConfirmModal";
import { invalidate, useApi, useInstance } from "@/components/InstanceProvider";
import { useAction } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { basicPolicy, LIMITS, queueArn, queueHref, type Duration, type QueueDetails, type QueueForm, type QueueSummary, type TimeUnit } from "@/lib/sqs";

// ---------- Data ----------

export const queuePath = (name: string, part?: string) => `/api/sqs/queues/${encodeURIComponent(name)}${part ? `/${part}` : ""}`;

/** The queue, refreshed every 10 seconds so its message counts stay current, as in the console. */
export function useQueue(name: string | null) {
  return useApi<QueueDetails>(name ? queuePath(name) : null, { refreshInterval: 10_000 });
}

/** Marks the queue list, and the queue with its tabs' data, as stale after a change. */
export async function refreshQueues(name?: string) {
  const parts = name ? [undefined, "subscriptions", "triggers", "redrive", "metrics"].map((p) => invalidate(queuePath(name, p))) : [];
  await Promise.all([invalidate("/api/sqs/queues"), ...parts]);
}

export function queueCrumbs(name?: string, page?: { text: string; href: string }) {
  return [
    { text: "Amazon SQS", href: "/sqs" },
    { text: "Queues", href: "/sqs" },
    ...(name ? [{ text: name, href: queueHref(name) }] : []),
    ...(page ? [page] : []),
  ];
}

// ---------- Dialogs ----------

export function DeleteQueueModal({ queue, onDismiss, onDeleted }: { queue: QueueSummary; onDismiss: () => void; onDeleted: () => void }) {
  const run = useAction();
  return (
    <ConfirmModal
      visible
      title="Delete queue"
      confirmLabel="Delete"
      confirmPhrase="delete"
      onDismiss={onDismiss}
      onConfirm={async () => {
        const done = await run(() => api(queuePath(queue.name), { method: "DELETE" }), `The queue ${queue.name} was deleted.`);
        if (done.ok) {
          await refreshQueues();
          onDeleted();
        }
      }}
    >
      <Box>
        The queue <b>{queue.name}</b> and all its messages will be deleted. You can&apos;t undo this. A new queue with the same name can be created after 60 seconds.
      </Box>
    </ConfirmModal>
  );
}

export function PurgeQueueModal({ queue, onDismiss, onDone }: { queue: QueueSummary; onDismiss: () => void; onDone: () => void }) {
  const run = useAction();
  return (
    <ConfirmModal
      visible
      title="Purge queue"
      confirmLabel="Purge"
      confirmPhrase="purge"
      onDismiss={onDismiss}
      onConfirm={async () => {
        const done = await run(() => api(queuePath(queue.name, "purge"), { method: "POST" }), `The queue ${queue.name} was purged.`);
        if (done.ok) {
          await refreshQueues(queue.name);
          onDone();
        }
      }}
    >
      <Box>
        All messages in <b>{queue.name}</b> will be deleted, including messages in flight. You can&apos;t undo this, and a queue can be purged only once every 60 seconds.
      </Box>
    </ConfirmModal>
  );
}

// ---------- The create / edit form ----------

function DurationField({ label, description, value, onChange, limit }: { label: string; description: string; value: Duration; onChange: (d: Duration) => void; limit: (typeof LIMITS)[keyof typeof LIMITS] }) {
  return (
    <FormField label={label} description={description} constraintText={`Should be ${limit.range}.`}>
      <Grid gridDefinition={[{ colspan: 7 }, { colspan: 5 }]}>
        <Input type="number" value={value.value} ariaLabel={label} onChange={({ detail }) => onChange({ ...value, value: detail.value })} />
        <Select
          ariaLabel={`${label} unit`}
          selectedOption={{ value: value.unit, label: value.unit.charAt(0).toUpperCase() + value.unit.slice(1) }}
          options={limit.units.map((u) => ({ value: u, label: u.charAt(0).toUpperCase() + u.slice(1) }))}
          onChange={({ detail }) => onChange({ ...value, unit: detail.selectedOption.value as TimeUnit })}
        />
      </Grid>
    </FormField>
  );
}

function WhoField({ label, value, onChange }: { label: string; value: QueueForm["send"]; onChange: (v: QueueForm["send"]) => void }) {
  return (
    <FormField label={label}>
      <SpaceBetween size="xs">
        <RadioGroup
          value={value.who}
          onChange={({ detail }) => onChange({ ...value, who: detail.value as QueueForm["send"]["who"] })}
          items={[
            { value: "owner", label: "Only the queue owner", description: "Only the owner of the queue can do this." },
            { value: "specified", label: "Only the specified AWS accounts, IAM users and roles", description: "Account IDs, user ARNs and role ARNs, separated by commas." },
          ]}
        />
        {value.who === "specified" && (
          <Textarea value={value.principals} rows={2} ariaLabel={`${label}: principals`} placeholder="111122223333, arn:aws:iam::111122223333:role/my-role" onChange={({ detail }) => onChange({ ...value, principals: detail.value })} />
        )}
      </SpaceBetween>
    </FormField>
  );
}

/** The sections of Create queue and Edit queue, in the console's order. */
export function QueueFormSections({ form: f, set, creating }: { form: QueueForm; set: (f: QueueForm) => void; creating: boolean }) {
  const { region } = useInstance();
  const queues = useApi<{ queues: QueueSummary[] }>("/api/sqs/queues");
  const keys = useApi<{ keys: { id: string; arn: string; alias?: string }[] }>(f.sse === "kms" ? "/api/dynamodb/resources?type=kms" : null);
  const [keyMode, setKeyMode] = useState<"choose" | "enter">(() => (f.kmsKey && !f.kmsKey.startsWith("alias/") && !f.kmsKey.startsWith("arn:") ? "enter" : "choose"));
  const fifo = f.type === "fifo";
  const arn = queueArn(f.name || "queue-name", region);
  const others = (queues.data?.queues ?? []).filter((q) => q.name !== f.name);
  const sameType = others.filter((q) => q.type === f.type);
  const keyOptions = [
    { value: "alias/aws/sqs", label: "(Default) alias/aws/sqs", description: "The AWS managed key for Amazon SQS" },
    ...(keys.data?.keys ?? []).map((k) => ({ value: k.alias ? `alias/${k.alias.replace(/^alias\//, "")}` : k.arn, label: k.alias ?? k.id, description: k.arn })),
  ];
  return (
    <SpaceBetween size="l">
      {creating && (
        <Container header={<Header variant="h2">Details</Header>}>
          <SpaceBetween size="l">
            <FormField label="Type" description="You can't change the queue type after you create a queue.">
              <Tiles
                value={f.type}
                onChange={({ detail }) => {
                  const type = detail.value as QueueForm["type"];
                  const base = f.name.replace(/\.fifo$/, "");
                  set({ ...f, type, name: type === "fifo" ? (base ? `${base}.fifo` : "") : base, dlq: { ...f.dlq, arn: "" } });
                }}
                items={[
                  { value: "standard", label: "Standard", description: "At-least-once delivery; messages may arrive out of order. Nearly unlimited throughput." },
                  { value: "fifo", label: "FIFO", description: "First-in, first-out delivery, and each message is processed exactly once." },
                ]}
              />
            </FormField>
            <FormField
              label="Name"
              constraintText={`A queue name is case-sensitive and can have up to 80 characters: letters, numbers, hyphens (-) and underscores (_).${fifo ? " A FIFO queue name must end with .fifo." : ""}`}
            >
              <Input value={f.name} placeholder={fifo ? "MyQueue.fifo" : "MyQueue"} onChange={({ detail }) => set({ ...f, name: detail.value })} />
            </FormField>
          </SpaceBetween>
        </Container>
      )}
      <Container header={<Header variant="h2" description="Set the maximum message size, visibility to other consumers, and message retention.">Configuration</Header>}>
        <SpaceBetween size="l">
          <Grid gridDefinition={[{ colspan: { default: 12, s: 6 } }, { colspan: { default: 12, s: 6 } }]}>
            <DurationField label="Visibility timeout" description="How long a received message stays hidden from other consumers." value={f.visibility} onChange={(visibility) => set({ ...f, visibility })} limit={LIMITS.visibility} />
            <DurationField label="Message retention period" description="How long messages are kept if they aren't deleted." value={f.retention} onChange={(retention) => set({ ...f, retention })} limit={LIMITS.retention} />
          </Grid>
          <Grid gridDefinition={[{ colspan: { default: 12, s: 6 } }, { colspan: { default: 12, s: 6 } }]}>
            <DurationField label="Delivery delay" description="How long new messages stay hidden before they can be received." value={f.delay} onChange={(delay) => set({ ...f, delay })} limit={LIMITS.delay} />
            <FormField label="Maximum message size" description="The largest message the queue accepts." constraintText="Should be between 1 KiB and 1024 KiB.">
              <Grid gridDefinition={[{ colspan: 7 }, { colspan: 5 }]}>
                <Input type="number" value={f.maxSize} ariaLabel="Maximum message size" onChange={({ detail }) => set({ ...f, maxSize: detail.value })} />
                <Box padding={{ top: "xs" }}>KiB</Box>
              </Grid>
            </FormField>
          </Grid>
          <Grid gridDefinition={[{ colspan: { default: 12, s: 6 } }]}>
            <FormField label="Receive message wait time" description="How long a receive call waits for messages to arrive (long polling)." constraintText="Should be between 0 and 20 seconds.">
              <Grid gridDefinition={[{ colspan: 7 }, { colspan: 5 }]}>
                <Input type="number" value={f.waitTime} ariaLabel="Receive message wait time" onChange={({ detail }) => set({ ...f, waitTime: detail.value })} />
                <Box padding={{ top: "xs" }}>Seconds</Box>
              </Grid>
            </FormField>
          </Grid>
          {fifo && (
            <SpaceBetween size="s">
              <Checkbox checked={f.contentBasedDeduplication} onChange={({ detail }) => set({ ...f, contentBasedDeduplication: detail.checked })} description="Use a hash of the message body as the deduplication ID, so senders don't have to provide one.">
                Content-based deduplication
              </Checkbox>
              <Checkbox
                checked={f.highThroughput}
                onChange={({ detail }) => set({ ...f, highThroughput: detail.checked, deduplicationScope: detail.checked ? "messageGroup" : "queue", throughputLimit: detail.checked ? "perMessageGroupId" : "perQueue" })}
                description="Higher throughput, by deduplicating and limiting throughput per message group."
              >
                Enable high throughput FIFO
              </Checkbox>
              <Grid gridDefinition={[{ colspan: { default: 12, s: 6 } }, { colspan: { default: 12, s: 6 } }]}>
                <FormField label="Deduplication scope">
                  <Select
                    disabled={f.highThroughput}
                    selectedOption={{ value: f.deduplicationScope, label: f.deduplicationScope === "queue" ? "Queue" : "Message group" }}
                    options={[{ value: "queue", label: "Queue" }, { value: "messageGroup", label: "Message group" }]}
                    onChange={({ detail }) => set({ ...f, deduplicationScope: detail.selectedOption.value as QueueForm["deduplicationScope"] })}
                  />
                </FormField>
                <FormField label="FIFO throughput limit">
                  <Select
                    disabled={f.highThroughput}
                    selectedOption={{ value: f.throughputLimit, label: f.throughputLimit === "perQueue" ? "Per queue" : "Per message group ID" }}
                    options={[{ value: "perQueue", label: "Per queue" }, { value: "perMessageGroupId", label: "Per message group ID" }]}
                    onChange={({ detail }) => set({ ...f, throughputLimit: detail.selectedOption.value as QueueForm["throughputLimit"] })}
                  />
                </FormField>
              </Grid>
            </SpaceBetween>
          )}
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2" description="Server-side encryption protects the messages stored in the queue.">Encryption</Header>}>
        <SpaceBetween size="l">
          <FormField label="Server-side encryption">
            <RadioGroup
              value={f.sse === "disabled" ? "disabled" : "enabled"}
              onChange={({ detail }) => set({ ...f, sse: detail.value === "disabled" ? "disabled" : "sqs" })}
              items={[
                { value: "disabled", label: "Disabled" },
                { value: "enabled", label: "Enabled" },
              ]}
            />
          </FormField>
          {f.sse !== "disabled" && (
            <FormField label="Encryption key type">
              <RadioGroup
                value={f.sse}
                onChange={({ detail }) => set({ ...f, sse: detail.value as QueueForm["sse"] })}
                items={[
                  { value: "sqs", label: "Amazon SQS key (SSE-SQS)", description: "A key that Amazon SQS creates, manages and uses for you." },
                  { value: "kms", label: "AWS Key Management Service key (SSE-KMS)", description: "A key in AWS KMS: the AWS managed key for SQS, or one of your own." },
                ]}
              />
            </FormField>
          )}
          {f.sse === "kms" && (
            <SpaceBetween size="l">
              <FormField label="Customer master key">
                <SpaceBetween size="xs">
                  <RadioGroup
                    value={keyMode}
                    onChange={({ detail }) => setKeyMode(detail.value as typeof keyMode)}
                    items={[
                      { value: "choose", label: "Choose a KMS key alias" },
                      { value: "enter", label: "Enter the KMS key alias or ARN" },
                    ]}
                  />
                  {keyMode === "choose" ? (
                    <Select
                      ariaLabel="KMS key"
                      statusType={keys.isLoading ? "loading" : "finished"}
                      selectedOption={keyOptions.find((o) => o.value === f.kmsKey) ?? null}
                      options={keyOptions}
                      onChange={({ detail }) => set({ ...f, kmsKey: detail.selectedOption.value! })}
                    />
                  ) : (
                    <Input value={f.kmsKey} ariaLabel="KMS key alias or ARN" placeholder="arn:aws:kms:region:account:key/key-id" onChange={({ detail }) => set({ ...f, kmsKey: detail.value })} />
                  )}
                </SpaceBetween>
              </FormField>
              <DurationField
                label="Data key reuse period"
                description="How long SQS reuses a data key before calling AWS KMS again."
                value={f.dataKeyReuse}
                onChange={(dataKeyReuse) => set({ ...f, dataKeyReuse })}
                limit={LIMITS.dataKeyReuse}
              />
            </SpaceBetween>
          )}
        </SpaceBetween>
      </Container>
      <Container header={<Header variant="h2" description="Who can access the queue. By default, only the queue owner can send and receive messages.">Access policy</Header>}>
        <SpaceBetween size="l">
          <FormField label="Choose method">
            <RadioGroup
              value={f.policyMode}
              onChange={({ detail }) => {
                const mode = detail.value as QueueForm["policyMode"];
                // Switching to Advanced starts from the policy the Basic choices make.
                set({ ...f, policyMode: mode, policyJson: mode === "advanced" && !f.policyJson ? basicPolicy(f, arn) : f.policyJson });
              }}
              items={[
                { value: "basic", label: "Basic", description: "Choose who can send and receive messages." },
                { value: "advanced", label: "Advanced", description: "Write the access policy as JSON." },
              ]}
            />
          </FormField>
          {f.policyMode === "basic" ? (
            <SpaceBetween size="l">
              <WhoField label="Define who can send messages to the queue" value={f.send} onChange={(send) => set({ ...f, send })} />
              <WhoField label="Define who can receive messages from the queue" value={f.receive} onChange={(receive) => set({ ...f, receive })} />
              <CodeBlock label="JSON (read-only)" code={basicPolicy(f, arn)} />
            </SpaceBetween>
          ) : (
            <CodeEditor ariaLabel="Access policy" value={f.policyJson} onChange={(policyJson) => set({ ...f, policyJson })} rows={16} />
          )}
        </SpaceBetween>
      </Container>
      <ExpandableSection variant="container" headerText="Redrive allow policy - optional" headerDescription="Which source queues can use this queue as their dead-letter queue." defaultExpanded={f.redriveAllow.enabled}>
        <SpaceBetween size="l">
          <Toggle checked={f.redriveAllow.enabled} onChange={({ detail }) => set({ ...f, redriveAllow: { ...f.redriveAllow, enabled: detail.checked } })}>
            {f.redriveAllow.enabled ? "Enabled" : "Disabled"}
          </Toggle>
          {f.redriveAllow.enabled && (
            <SpaceBetween size="l">
              <RadioGroup
                value={f.redriveAllow.permission}
                onChange={({ detail }) => set({ ...f, redriveAllow: { ...f.redriveAllow, permission: detail.value as QueueForm["redriveAllow"]["permission"] } })}
                items={[
                  { value: "allowAll", label: "Allow all", description: "Any queue can use this queue as its dead-letter queue." },
                  { value: "byQueue", label: "By queue", description: "Only the queues you choose (up to 10)." },
                  { value: "denyAll", label: "Deny all", description: "No queue can use this queue as its dead-letter queue." },
                ]}
              />
              {f.redriveAllow.permission === "byQueue" && (
                <FormField label="Source queues">
                  <Multiselect
                    selectedOptions={f.redriveAllow.queues.map((a) => ({ value: a, label: a.split(":").pop() }))}
                    options={others.map((q) => ({ value: q.arn, label: q.name, description: q.arn }))}
                    filteringType="auto"
                    placeholder="Choose queues"
                    onChange={({ detail }) => set({ ...f, redriveAllow: { ...f.redriveAllow, queues: detail.selectedOptions.map((o) => o.value!).slice(0, 10) } })}
                  />
                </FormField>
              )}
            </SpaceBetween>
          )}
        </SpaceBetween>
      </ExpandableSection>
      <ExpandableSection variant="container" headerText="Dead-letter queue - optional" headerDescription="Messages that can't be processed after the maximum receives are moved here." defaultExpanded={f.dlq.enabled}>
        <SpaceBetween size="l">
          <Toggle checked={f.dlq.enabled} onChange={({ detail }) => set({ ...f, dlq: { ...f.dlq, enabled: detail.checked } })}>
            {f.dlq.enabled ? "Enabled" : "Disabled"}
          </Toggle>
          {f.dlq.enabled && (
            <SpaceBetween size="l">
              <FormField label="Choose queue" description={`An existing ${fifo ? "FIFO" : "standard"} queue: a dead-letter queue must be the same type as its source.`}>
                <Select
                  placeholder="Choose a queue"
                  empty={`No other ${fifo ? "FIFO" : "standard"} queues`}
                  filteringType="auto"
                  statusType={queues.isLoading ? "loading" : "finished"}
                  selectedOption={f.dlq.arn ? { value: f.dlq.arn, label: f.dlq.arn } : null}
                  options={sameType.map((q) => ({ value: q.arn, label: q.arn }))}
                  onChange={({ detail }) => set({ ...f, dlq: { ...f.dlq, arn: detail.selectedOption.value! } })}
                />
              </FormField>
              <FormField label="Maximum receives" description="How many times a message can be received before it moves to the dead-letter queue." constraintText="Should be between 1 and 1000.">
                <Input type="number" value={f.dlq.maxReceives} onChange={({ detail }) => set({ ...f, dlq: { ...f.dlq, maxReceives: detail.value } })} />
              </FormField>
            </SpaceBetween>
          )}
        </SpaceBetween>
      </ExpandableSection>
      <ExpandableSection variant="container" headerText="Tags - optional" headerDescription="Labels for the queue: a key and an optional value each." defaultExpanded={f.tags.length > 0}>
        <S3TagsEditor tags={f.tags} onChange={(tags) => set({ ...f, tags })} max={50} />
      </ExpandableSection>
    </SpaceBetween>
  );
}
