"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import CodeBlock from "@/components/CodeBlock";
import CodeEditor from "@/components/CodeEditor";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi, useInstance } from "@/components/InstanceProvider";
import { useAction, type ActionError } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import type { FunctionConfig, InvokeResult } from "@/lib/lambda";
import { groupHref } from "@/lib/logs";

/** Templates for new test events. Written for this console; they follow each service's event shape. */
export const EVENT_TEMPLATES: { id: string; label: string; event: unknown }[] = [
  { id: "hello", label: "hello-world", event: { key1: "value1", key2: "value2", key3: "value3" } },
  {
    id: "http",
    label: "apigateway-http-api-proxy",
    event: {
      version: "2.0",
      routeKey: "GET /hello",
      rawPath: "/hello",
      rawQueryString: "name=Learner",
      headers: { "content-type": "application/json" },
      queryStringParameters: { name: "Learner" },
      requestContext: { http: { method: "GET", path: "/hello" }, stage: "$default" },
      isBase64Encoded: false,
    },
  },
  {
    id: "s3",
    label: "s3-put",
    event: {
      Records: [
        {
          eventVersion: "2.1",
          eventSource: "aws:s3",
          awsRegion: "us-east-1",
          eventName: "ObjectCreated:Put",
          s3: { bucket: { name: "example-bucket", arn: "arn:aws:s3:::example-bucket" }, object: { key: "test/key", size: 1024 } },
        },
      ],
    },
  },
  {
    id: "sqs",
    label: "sqs-receive-message",
    event: {
      Records: [
        {
          messageId: "19dd0b57-b21e-4ac1-bd88-01bbb068cb78",
          body: "Hello from SQS!",
          eventSource: "aws:sqs",
          eventSourceARN: "arn:aws:sqs:us-east-1:000000000000:my-queue",
          awsRegion: "us-east-1",
        },
      ],
    },
  },
  {
    id: "ddb",
    label: "dynamodb-update",
    event: {
      Records: [
        {
          eventName: "INSERT",
          eventSource: "aws:dynamodb",
          awsRegion: "us-east-1",
          dynamodb: { Keys: { Id: { N: "101" } }, NewImage: { Message: { S: "New item!" }, Id: { N: "101" } }, StreamViewType: "NEW_AND_OLD_IMAGES" },
        },
      ],
    },
  },
];

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

function prettyIfJson(text: string): string {
  try {
    return pretty(JSON.parse(text));
  } catch {
    return text;
  }
}

// ---------- Private test events ----------

/**
 * Private test events belong to whoever made them. Here they're kept in this browser,
 * per emulator and function; shareable ones go to the schema registry.
 */
const privateKey = (port: number | null, fn: string) => `port9297.lambda.events.${port}.${fn}`;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

function usePrivateEvents(fn: string) {
  const { port } = useInstance();
  const key = privateKey(port, fn);
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(key) ?? "{}", () => "{}");
  const events = useMemo(() => {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }, [raw]);
  const save = (name: string, event: unknown | null) => {
    const next = { ...events };
    if (event === null) delete next[name];
    else next[name] = event;
    localStorage.setItem(key, JSON.stringify(next));
    listeners.forEach((l) => l());
  };
  return { events, save };
}

export interface TestEventState {
  json: string;
  setJson: (json: string) => void;
  name: string;
}

/** The Test tab's "Test event" form. */
export function TestEventForm(props: {
  fn: string;
  qualifier?: string;
  state: TestEventState;
  onName: (name: string) => void;
  testing: boolean;
  onTest: () => void;
}) {
  const run = useAction();
  const priv = usePrivateEvents(props.fn);
  const { data: shared, mutate: refreshShared } = useApi<{ events: { name: string; event: unknown }[] }>(
    `/api/lambda/functions/${props.fn}/test-events`,
  );
  const [mode, setMode] = useState<"new" | "saved">("new");
  const [sharing, setSharing] = useState<"private" | "shareable">("private");
  const [template, setTemplate] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ name: string; sharing: "private" | "shareable" } | null>(null);
  const [saving, setSaving] = useState(false);

  const savedOptions = [
    ...Object.keys(priv.events).map((n) => ({ value: `private:${n}`, label: n, tags: ["Private"] })),
    ...(shared?.events ?? []).map((e) => ({ value: `shareable:${e.name}`, label: e.name, tags: ["Shareable"] })),
  ];
  const jsonError = useMemo(() => {
    try {
      JSON.parse(props.state.json);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  }, [props.state.json]);
  const nameError = mode === "new" && props.state.name && !/^[A-Za-z0-9._-]{1,25}$/.test(props.state.name)
    ? "Event names use up to 25 letters, numbers, dots (.), hyphens (-) and underscores (_)."
    : null;
  const currentSharing = mode === "saved" ? saved?.sharing ?? "private" : sharing;

  async function save() {
    if (jsonError || nameError || !props.state.name) return;
    const name = props.state.name;
    if (currentSharing === "private") {
      priv.save(name, JSON.parse(props.state.json));
      run(async () => undefined, `The test event ${name} was successfully saved.`);
    } else {
      setSaving(true);
      const done = await run(
        () => api(`/api/lambda/functions/${props.fn}/test-events`, { method: "PUT", body: JSON.stringify({ name, event: props.state.json }) }),
        `The test event ${name} was successfully saved.`,
      );
      setSaving(false);
      if (done.ok) await refreshShared();
    }
    setMode("saved");
    setSaved({ name, sharing: currentSharing });
  }

  async function remove() {
    if (!saved) return;
    if (saved.sharing === "private") priv.save(saved.name, null);
    else {
      const done = await run(
        () => api(`/api/lambda/functions/${props.fn}/test-events?event=${encodeURIComponent(saved.name)}`, { method: "DELETE" }),
        `The test event ${saved.name} was deleted.`,
      );
      if (!done.ok) return;
      await refreshShared();
    }
    setSaved(null);
    props.onName("");
  }

  return (
    <Container
      header={
        <Header
          variant="h2"
          description="To invoke your function without saving an event, configure the JSON event, then choose Test."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button loading={saving} disabled={!props.state.name || !!jsonError || !!nameError} onClick={save}>
                Save
              </Button>
              <Button variant="primary" onClick={props.onTest} loading={props.testing} disabled={!!jsonError}>
                Test
              </Button>
            </SpaceBetween>
          }
        >
          Test event
        </Header>
      }
    >
      <SpaceBetween size="l">
        <FormField label="Test event action">
          <RadioGroup
            value={mode}
            onChange={({ detail }) => setMode(detail.value as "new" | "saved")}
            items={[
              { value: "new", label: "Create new event" },
              { value: "saved", label: "Edit saved event", disabled: savedOptions.length === 0 },
            ]}
          />
        </FormField>
        {mode === "new" ? (
          <SpaceBetween size="l">
            <FormField label="Event name" constraintText="Maximum of 25 characters consisting of letters, numbers, dots, hyphens and underscores." errorText={nameError}>
              <Input value={props.state.name} placeholder="MyEventName" onChange={({ detail }) => props.onName(detail.value)} />
            </FormField>
            <FormField label="Event sharing settings">
              <RadioGroup
                value={sharing}
                onChange={({ detail }) => setSharing(detail.value as "private" | "shareable")}
                items={[
                  { value: "private", label: "Private", description: "This event is only available in the console to the event creator. Here it's kept in this browser." },
                  { value: "shareable", label: "Shareable", description: "This event is available to users with access to this function. It's stored in the schema registry lambda-testevent-schemas." },
                ]}
              />
            </FormField>
            <FormField label={<>Template - <i>optional</i></>}>
              <Select
                placeholder="Choose a template"
                selectedOption={template ? { value: template, label: EVENT_TEMPLATES.find((t) => t.id === template)?.label } : null}
                filteringType="auto"
                options={EVENT_TEMPLATES.map((t) => ({ value: t.id, label: t.label }))}
                onChange={({ detail }) => {
                  const next = EVENT_TEMPLATES.find((t) => t.id === detail.selectedOption.value)!;
                  setTemplate(next.id);
                  props.state.setJson(pretty(next.event));
                }}
              />
            </FormField>
          </SpaceBetween>
        ) : (
          <FormField label="Event name" secondaryControl={<Button disabled={!saved} onClick={remove}>Delete</Button>}>
            <Select
              placeholder="Choose a saved event"
              selectedOption={saved ? { value: `${saved.sharing}:${saved.name}`, label: saved.name } : null}
              options={savedOptions}
              onChange={({ detail }) => {
                const [kind, ...rest] = detail.selectedOption.value!.split(":");
                const name = rest.join(":");
                const event = kind === "private" ? priv.events[name] : shared?.events.find((e) => e.name === name)?.event;
                setSaved({ name, sharing: kind as "private" | "shareable" });
                props.onName(name);
                props.state.setJson(pretty(event ?? {}));
              }}
            />
          </FormField>
        )}
        <FormField
          label="Event JSON"
          stretch
          errorText={jsonError ? `Invalid JSON: ${jsonError}` : undefined}
          secondaryControl={
            <Button disabled={!!jsonError} onClick={() => props.state.setJson(pretty(JSON.parse(props.state.json)))}>
              Format JSON
            </Button>
          }
        >
          <CodeEditor ariaLabel="Event JSON" value={props.state.json} onChange={props.state.setJson} rows={14} />
        </FormField>
      </SpaceBetween>
    </Container>
  );
}

/** The execution result when the Invoke call itself failed, so the function never ran. */
export function InvokeFailure({ error }: { error: ActionError }) {
  return (
    <Alert type="error" header="Executing function: failed">
      Calling the invoke API action failed with this message: {error.message}
      <Box variant="small">{error.title}</Box>
    </Alert>
  );
}

/** "Execution result": status, then Details with the response, summary and log output. */
export function ExecutionResult({ result, config }: { result: InvokeResult; config: FunctionConfig }) {
  const failed = Boolean(result.functionError);
  const s = result.summary;
  return (
    <Alert
      type={failed ? "error" : "success"}
      header={
        <>
          Executing function: {failed ? "failed" : "succeeded"} (
          <ConsoleLink href={groupHref(config.logging.group)}>logs</ConsoleLink>)
        </>
      }
    >
      <ExpandableSection headerText="Details" defaultExpanded>
        <SpaceBetween size="m">
          <Box>
            {failed
              ? `The function returned an error (${result.functionError}).`
              : "The area below shows the last 4 KB of the execution log."}
          </Box>
          <CodeBlock label="Response" code={prettyIfJson(result.response) || "null"} />
          <Header variant="h3">Summary</Header>
          <ColumnLayout columns={3} variant="text-grid">
            <Field label="Code SHA-256">{config.codeSha256 ?? "-"}</Field>
            <Field label="Request ID">{s.requestId ?? result.requestId ?? "-"}</Field>
            <Field label="Init duration">{s.initDuration ?? "-"}</Field>
            <Field label="Duration">{s.duration ?? "-"}</Field>
            <Field label="Billed duration">{s.billedDuration ?? "-"}</Field>
            <Field label="Resources configured">{s.memorySize ?? `${config.memorySize} MB`}</Field>
            <Field label="Max memory used">{s.maxMemoryUsed ?? "-"}</Field>
            {result.executedVersion && <Field label="Executed version">{result.executedVersion}</Field>}
          </ColumnLayout>
          <CodeBlock label="Log output" code={result.logs || "(no log output)"} />
          <Box variant="small">
            The full logs of every invocation are in CloudWatch Logs, in the log group{" "}
            <ConsoleLink href={groupHref(config.logging.group)}>{config.logging.group}</ConsoleLink>.
          </Box>
        </SpaceBetween>
      </ExpandableSection>
    </Alert>
  );
}
