"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import AttributeEditor from "@cloudscape-design/components/attribute-editor";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import FormField from "@cloudscape-design/components/form-field";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Link from "@cloudscape-design/components/link";
import Modal from "@cloudscape-design/components/modal";
import ProgressBar from "@cloudscape-design/components/progress-bar";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import Textarea from "@cloudscape-design/components/textarea";
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { PurgeQueueModal, queueCrumbs, queuePath, refreshQueues, useQueue } from "@/components/sqs";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { queueHref, sendError, type AttributeType, type MessageAttributeInput, type QueueDetails, type ReceivedMessage, type SendInput } from "@/lib/sqs";

export default function SendReceivePage() {
  const name = decodeURIComponent(useParams<{ queue: string }>().queue);
  const { data, error, mutate } = useQueue(name);
  useBreadcrumbs(queueCrumbs(name, { text: "Send and receive messages", href: "#" }));
  if (error) return <Alert type="error" header="Couldn't load the queue">{error.message}</Alert>;
  if (!data) return <StatusIndicator type="loading">Loading queue</StatusIndicator>;
  return <SendReceive queue={data} refresh={() => void mutate()} />;
}

const blankMessage = (): SendInput & { delayUnit: "seconds" | "minutes"; delay: string } => ({ body: "", attributes: [], groupId: "", deduplicationId: "", delay: "0", delayUnit: "seconds" });

function SendMessage({ queue, onSent }: { queue: QueueDetails; onSent: () => void }) {
  const run = useAction();
  const fifo = queue.type === "fifo";
  const [m, setM] = useState(blankMessage);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const input: SendInput = {
    body: m.body,
    attributes: m.attributes,
    groupId: fifo ? m.groupId : undefined,
    deduplicationId: fifo ? m.deduplicationId : undefined,
    delaySeconds: fifo ? undefined : Number(m.delay || 0) * (m.delayUnit === "minutes" ? 60 : 1),
  };
  const problem = sendError(input, { type: queue.type, contentBasedDeduplication: queue.contentBasedDeduplication, maxSizeBytes: Number(queue.attributes.MaximumMessageSize ?? 1048576) });
  const setAttr = (i: number, a: Partial<MessageAttributeInput>) => setM({ ...m, attributes: m.attributes.map((x, j) => (j === i ? { ...x, ...a } : x)) });
  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => { setM(blankMessage()); setTouched(false); }}>Clear content</Button>
              <Button
                variant="primary"
                loading={busy}
                onClick={async () => {
                  setTouched(true);
                  if (problem) return;
                  setBusy(true);
                  const done = await run(
                    () => api<{ id: string }>(queuePath(queue.name, "messages"), { method: "POST", body: JSON.stringify({ send: input }) }),
                    (r) => `Your message has been sent and is ready to be received. Message ID: ${r.id}`,
                    { inlineError: true },
                  );
                  setBusy(false);
                  if (!done.ok) {
                    setError(done.error);
                    return;
                  }
                  setError(null);
                  setTouched(false);
                  setM({ ...m, deduplicationId: "" });
                  onSent();
                }}
              >
                Send message
              </Button>
            </SpaceBetween>
          }
        >
          Send message
        </Header>
      }
    >
      <SpaceBetween size="l">
        <FormField label="Message body" description="The text of the message: up to the queue's maximum message size." errorText={touched ? problem : undefined}>
          <Textarea value={m.body} rows={6} placeholder="Enter message body" onChange={({ detail }) => setM({ ...m, body: detail.value })} />
        </FormField>
        {fifo ? (
          <Grid gridDefinition={[{ colspan: { default: 12, s: 6 } }, { colspan: { default: 12, s: 6 } }]}>
            <FormField label="Message group ID" description="Messages in the same group are received in order.">
              <Input value={m.groupId ?? ""} onChange={({ detail }) => setM({ ...m, groupId: detail.value })} />
            </FormField>
            <FormField
              label={<>Message deduplication ID{queue.contentBasedDeduplication ? <> - <i>optional</i></> : null}</>}
              description={queue.contentBasedDeduplication ? "Content-based deduplication is on: SQS uses a hash of the body if you leave this empty." : "Messages with the same ID sent within 5 minutes are delivered only once."}
            >
              <Input value={m.deduplicationId ?? ""} onChange={({ detail }) => setM({ ...m, deduplicationId: detail.value })} />
            </FormField>
          </Grid>
        ) : (
          <FormField label="Delivery delay" description="How long this message stays hidden before it can be received." constraintText="Should be between 0 seconds and 15 minutes.">
            <Grid gridDefinition={[{ colspan: 4 }, { colspan: 3 }]}>
              <Input type="number" value={m.delay} ariaLabel="Delivery delay" onChange={({ detail }) => setM({ ...m, delay: detail.value })} />
              <Select
                ariaLabel="Delivery delay unit"
                selectedOption={{ value: m.delayUnit, label: m.delayUnit === "seconds" ? "Seconds" : "Minutes" }}
                options={[{ value: "seconds", label: "Seconds" }, { value: "minutes", label: "Minutes" }]}
                onChange={({ detail }) => setM({ ...m, delayUnit: detail.selectedOption.value as "seconds" | "minutes" })}
              />
            </Grid>
          </FormField>
        )}
        <ExpandableSection headerText="Message attributes - optional" headerDescription="Up to 10 typed name-value pairs, for consumers to read without parsing the body.">
          <AttributeEditor
            items={m.attributes}
            addButtonText="Add attribute"
            removeButtonText="Remove"
            disableAddButton={m.attributes.length >= 10}
            onAddButtonClick={() => setM({ ...m, attributes: [...m.attributes, { name: "", type: "String", value: "" }] })}
            onRemoveButtonClick={({ detail }) => setM({ ...m, attributes: m.attributes.filter((_, i) => i !== detail.itemIndex) })}
            empty="This message has no attributes."
            definition={[
              { label: "Name", control: (a, i) => <Input value={a.name} placeholder="Enter name" onChange={({ detail }) => setAttr(i, { name: detail.value })} /> },
              {
                label: "Type",
                control: (a, i) => (
                  <Select
                    selectedOption={{ value: a.type, label: a.type }}
                    options={(["String", "Number", "Binary"] as AttributeType[]).map((t) => ({ value: t, label: t }))}
                    onChange={({ detail }) => setAttr(i, { type: detail.selectedOption.value as AttributeType })}
                  />
                ),
              },
              { label: "Value", control: (a, i) => <Input value={a.value} placeholder={a.type === "Binary" ? "Base64-encoded value" : "Enter value"} onChange={({ detail }) => setAttr(i, { value: detail.value })} /> },
            ]}
          />
        </ExpandableSection>
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Container>
  );
}

function MessageModal({ message, onDismiss }: { message: ReceivedMessage; onDismiss: () => void }) {
  let pretty: string | null = null;
  try {
    pretty = JSON.stringify(JSON.parse(message.body), null, 2);
  } catch {
    pretty = null;
  }
  return (
    <Modal visible size="large" onDismiss={onDismiss} header={`Message: ${message.id}`} footer={<Box float="right"><Button variant="primary" onClick={onDismiss}>Done</Button></Box>}>
      <Tabs
        tabs={[
          { id: "body", label: "Body", content: <CodeBlock label="Message body" code={pretty ?? message.body} /> },
          {
            id: "attributes",
            label: "Attributes",
            content: (
              <Table
                variant="embedded"
                items={message.attributes}
                columnDefinitions={[
                  { id: "name", header: "Name", cell: (a) => a.name },
                  { id: "type", header: "Type", cell: (a) => a.type },
                  { id: "value", header: "Value", cell: (a) => a.value },
                ]}
                empty={<Box textAlign="center">No attributes</Box>}
              />
            ),
          },
          {
            id: "details",
            label: "Details",
            content: (
              <ColumnLayout columns={2} variant="text-grid">
                <Field label="Message ID">{message.id}</Field>
                <Field label="MD5 of message body">{message.md5}</Field>
                <Field label="Sent">{formatDate(message.sentAt)}</Field>
                <Field label="First received">{formatDate(message.firstReceivedAt)}</Field>
                <Field label="Receive count">{message.receiveCount}</Field>
                <Field label="Size">{message.size} bytes</Field>
                <Field label="Sender ID">{message.senderId ?? "-"}</Field>
                {message.groupId && <Field label="Message group ID">{message.groupId}</Field>}
                {message.deduplicationId && <Field label="Message deduplication ID">{message.deduplicationId}</Field>}
                {message.sequenceNumber && <Field label="Sequence number">{message.sequenceNumber}</Field>}
              </ColumnLayout>
            ),
          },
        ]}
      />
    </Modal>
  );
}

function PollSettingsModal({ value, onDismiss, onSave }: { value: { seconds: string; max: string }; onDismiss: () => void; onSave: (v: { seconds: string; max: string }) => void }) {
  const [v, setV] = useState(value);
  const problem =
    !(Number(v.seconds) >= 1 && Number(v.seconds) <= 60) ? "Polling duration must be between 1 and 60 seconds." : !(Number(v.max) >= 1 && Number(v.max) <= 100) ? "Maximum message count must be between 1 and 100." : null;
  return (
    <Modal
      visible
      onDismiss={onDismiss}
      header="Edit poll settings"
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>Cancel</Button>
            <Button variant="primary" disabled={Boolean(problem)} onClick={() => onSave(v)}>Save</Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <FormField label="Polling duration" description="How long to keep polling, in seconds." constraintText="1 to 60 seconds">
          <Input type="number" value={v.seconds} onChange={({ detail }) => setV({ ...v, seconds: detail.value })} />
        </FormField>
        <FormField label="Maximum message count" description="Stop polling once this many messages have been received." constraintText="1 to 100" errorText={problem}>
          <Input type="number" value={v.max} onChange={({ detail }) => setV({ ...v, max: detail.value })} />
        </FormField>
      </SpaceBetween>
    </Modal>
  );
}

function SendReceive({ queue, refresh }: { queue: QueueDetails; refresh: () => void }) {
  const run = useAction();
  const [settings, setSettings] = useState({ seconds: "20", max: "10" });
  const [editing, setEditing] = useState(false);
  const [messages, setMessages] = useState<ReceivedMessage[]>([]);
  const [selected, setSelected] = useState<ReceivedMessage[]>([]);
  const [viewing, setViewing] = useState<ReceivedMessage | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [purging, setPurging] = useState(false);
  const [polling, setPolling] = useState<{ started: number; elapsed: number } | null>(null);
  const [error, setError] = useState<ActionError | null>(null);
  const abort = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => {
    abort.current?.abort();
    if (timer.current) clearInterval(timer.current);
  }, []);

  const stop = () => {
    abort.current?.abort();
    abort.current = null;
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    setPolling(null);
  };

  const poll = async () => {
    const controller = new AbortController();
    abort.current = controller;
    const started = Date.now();
    setPolling({ started, elapsed: 0 });
    setError(null);
    timer.current = setInterval(() => setPolling((p) => (p ? { ...p, elapsed: Date.now() - p.started } : p)), 250);
    const done = await run(
      () => api<{ messages: ReceivedMessage[] }>(queuePath(queue.name, "messages"), { method: "POST", body: JSON.stringify({ poll: { seconds: Number(settings.seconds), max: Number(settings.max) } }), signal: controller.signal }),
      undefined,
      { inlineError: true },
    );
    if (abort.current !== controller) return; // Stopped.
    stop();
    if (!done.ok) {
      setError(done.error);
      return;
    }
    // Newly received copies replace older ones (a message received again gets a new receipt handle).
    setMessages((old) => {
      const fresh = new Map(done.value.messages.map((m) => [m.id, m]));
      return [...done.value.messages, ...old.filter((m) => !fresh.has(m.id))];
    });
    refresh();
  };

  const seconds = Number(settings.seconds);
  return (
    <ContentLayout
      header={
        <Header variant="h1" description={<Link href={queueHref(queue.name)}>{queue.name}</Link>} actions={<Button onClick={() => setPurging(true)}>Purge</Button>}>
          Send and receive messages
        </Header>
      }
    >
      <SpaceBetween size="l">
        <SendMessage queue={queue} onSent={refresh} />
        <Container
          header={
            <Header
              variant="h2"
              description="Polling receives messages without deleting them: they stay hidden for the visibility timeout, then can be received again. Delete them when you're done."
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Button disabled={Boolean(polling)} onClick={() => setEditing(true)}>Edit poll settings</Button>
                  <Button disabled={!polling} onClick={stop}>Stop polling</Button>
                  <Button variant="primary" disabled={Boolean(polling)} onClick={poll}>Poll for messages</Button>
                </SpaceBetween>
              }
            >
              Receive messages
            </Header>
          }
        >
          <ColumnLayout columns={4} variant="text-grid">
            <Field label="Messages available">{queue.available}</Field>
            <Field label="Polling duration">{seconds} seconds</Field>
            <Field label="Maximum message count">{settings.max}</Field>
            <Field label="Polling progress">
              {polling ? (
                <ProgressBar value={Math.min(100, (polling.elapsed / (seconds * 1000)) * 100)} additionalInfo={`${messages.length} messages received`} ariaLabel="Polling progress" />
              ) : (
                "0%"
              )}
            </Field>
          </ColumnLayout>
        </Container>
        <ActionErrorAlert error={error} />
        <Table
          items={messages}
          trackBy="id"
          selectionType="multi"
          selectedItems={selected}
          onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
          header={
            <Header
              counter={`(${messages.length})`}
              actions={
                <Button disabled={!selected.length} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
              }
            >
              Messages
            </Header>
          }
          columnDefinitions={[
            { id: "id", header: "ID", cell: (m) => <Link onFollow={(e) => { e.preventDefault(); setViewing(m); }} href="#">{m.id}</Link> },
            { id: "sent", header: "Sent", cell: (m) => formatDate(m.sentAt) },
            { id: "size", header: "Size", cell: (m) => `${m.size} bytes` },
            { id: "count", header: "Receive count", cell: (m) => m.receiveCount },
          ]}
          empty={
            <Box textAlign="center" color="inherit">
              <b>No messages</b>
              <Box color="inherit">Choose Poll for messages to receive messages from the queue.</Box>
            </Box>
          }
        />
      </SpaceBetween>
      {editing && <PollSettingsModal value={settings} onDismiss={() => setEditing(false)} onSave={(v) => { setSettings(v); setEditing(false); }} />}
      {viewing && <MessageModal message={viewing} onDismiss={() => setViewing(null)} />}
      <ConfirmModal
        visible={deleting}
        title="Delete Messages"
        confirmLabel="Delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(
            () => api<{ failed: string[] }>(queuePath(queue.name, "messages"), { method: "DELETE", body: JSON.stringify({ receiptHandles: selected.map((m) => m.receiptHandle) }) }),
            (r) =>
              r.failed.length
                ? `${selected.length - r.failed.length} message(s) deleted; ${r.failed.length} couldn't be deleted because their receipt handles expired. Poll again to get new ones.`
                : `${selected.length} message(s) deleted.`,
          );
          if (!done.ok) return;
          setDeleting(false);
          const gone = new Set(selected.map((m) => m.id));
          setMessages(messages.filter((m) => !gone.has(m.id)));
          setSelected([]);
          await refreshQueues(queue.name);
        }}
      >
        <Box>The {selected.length} selected message(s) will be deleted from the queue. You can&apos;t undo this.</Box>
      </ConfirmModal>
      {purging && (
        <PurgeQueueModal
          queue={queue}
          onDismiss={() => setPurging(false)}
          onDone={() => {
            setPurging(false);
            setMessages([]);
            setSelected([]);
            refresh();
          }}
        />
      )}
    </ContentLayout>
  );
}
