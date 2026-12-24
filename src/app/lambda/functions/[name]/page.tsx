"use client";

import { useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import AttributeEditor from "@cloudscape-design/components/attribute-editor";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import FileUpload from "@cloudscape-design/components/file-upload";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Link from "@cloudscape-design/components/link";
import Modal from "@cloudscape-design/components/modal";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import CodeBlock from "@/components/CodeBlock";
import CodeEditor from "@/components/CodeEditor";
import ConfirmModal from "@/components/ConfirmModal";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError, type ActionResult } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatBytes, formatDate } from "@/lib/format";
import { envKeyError, runtimeLabel, type FunctionSummary } from "@/lib/lambda";
import { groupHref } from "@/lib/logs";

interface CodeFile {
  path: string;
  content: string | null;
  size: number;
}

interface FunctionDetails {
  config: FunctionSummary;
  files: CodeFile[];
  codeError?: string;
  packageType: string;
}

interface InvokeResult {
  statusCode?: number;
  functionError?: string;
  response: string;
  logs: string;
  requestId?: string;
  durationMs: number;
}

/** Sample test events. Written for this console; they follow each service's event shape. */
const EVENT_TEMPLATES: { id: string; label: string; event: unknown }[] = [
  { id: "hello", label: "Hello world", event: { name: "Learner", message: "Hello from the test event" } },
  {
    id: "http",
    label: "API Gateway HTTP API (payload 2.0)",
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
    label: "S3 object created",
    event: {
      Records: [
        {
          eventSource: "aws:s3",
          eventName: "ObjectCreated:Put",
          awsRegion: "us-east-1",
          s3: { bucket: { name: "my-bucket", arn: "arn:aws:s3:::my-bucket" }, object: { key: "uploads/photo.jpg", size: 1024 } },
        },
      ],
    },
  },
  {
    id: "sqs",
    label: "SQS message",
    event: {
      Records: [
        {
          messageId: "11111111-2222-3333-4444-555555555555",
          body: '{"orderId": 42}',
          eventSource: "aws:sqs",
          eventSourceARN: "arn:aws:sqs:us-east-1:000000000000:my-queue",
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

export default function FunctionPage() {
  const { name } = useParams<{ name: string }>();
  const router = useRouter();
  const run = useAction();
  useBreadcrumbs([
    { text: "Lambda", href: "/lambda" },
    { text: "Functions", href: "/lambda" },
    { text: name, href: `/lambda/functions/${name}` },
  ]);

  const { data, error, isLoading, mutate } = useApi<FunctionDetails>(`/api/lambda/functions/${name}`);
  const [activeTab, setActiveTab] = useState("code");
  const [event, setEvent] = useState(pretty(EVENT_TEMPLATES[0].event));
  const [result, setResult] = useState<InvokeResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function test() {
    setTesting(true);
    const r = await run(() =>
      api<InvokeResult>(`/api/lambda/functions/${name}/invoke`, { method: "POST", body: JSON.stringify({ event }) }),
    );
    setTesting(false);
    if (r.ok) setResult(r.value);
  }

  if (isLoading) return <StatusIndicator type="loading">Loading function</StatusIndicator>;
  if (error || !data) {
    return <StatusIndicator type="error">{error?.message ?? "Function not found."}</StatusIndicator>;
  }
  const config = data.config;

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description={config.description}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={() => setDeleting(true)}>Delete</Button>
            <Button iconName="file" onClick={() => router.push(groupHref(`/aws/lambda/${name}`))}>
              View CloudWatch logs
            </Button>
            <CopyToClipboard
              variant="button"
              textToCopy={config.arn ?? ""}
              copyButtonText="Copy ARN"
              copySuccessText="ARN copied"
              copyErrorText="Couldn't copy"
            />
          </SpaceBetween>
        }
      >
        {name}
      </Header>

      <Container header={<Header variant="h2">Function overview</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <div>
            <Box variant="awsui-key-label">Runtime</Box>
            {runtimeLabel(config.runtime)}
          </div>
          <div>
            <Box variant="awsui-key-label">Handler</Box>
            {config.handler}
          </div>
          <div>
            <Box variant="awsui-key-label">Last modified</Box>
            {formatDate(config.lastModified)}
          </div>
          <div>
            <Box variant="awsui-key-label">Function ARN</Box>
            {config.arn}
          </div>
        </ColumnLayout>
      </Container>

      <Tabs
        activeTabId={activeTab}
        onChange={({ detail }) => setActiveTab(detail.activeTabId)}
        tabs={[
          {
            id: "code",
            label: "Code",
            content: (
              <SpaceBetween size="l">
                <CodeTab
                  key={config.lastModified}
                  name={name}
                  details={data}
                  testing={testing}
                  onTest={test}
                  onDeployed={() => mutate()}
                />
                {result && <ExecutionResult key={result.requestId} result={result} functionName={name} />}
              </SpaceBetween>
            ),
          },
          {
            id: "test",
            label: "Test",
            content: (
              <SpaceBetween size="l">
                <TestTab event={event} onEventChange={setEvent} testing={testing} onTest={test} />
                {result && <ExecutionResult key={result.requestId} result={result} functionName={name} />}
              </SpaceBetween>
            ),
          },
          {
            id: "configuration",
            label: "Configuration",
            content: <ConfigurationTab key={config.lastModified} name={name} config={config} onSaved={() => mutate()} />,
          },
        ]}
      />

      <ConfirmModal
        visible={deleting}
        title={`Delete ${name}`}
        confirmLabel="Delete"
        confirmPhrase="confirm"
        warning="Deleting a function removes its code and configuration permanently. Its execution role is kept."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(
            () => api(`/api/lambda/functions/${name}`, { method: "DELETE" }),
            `Deleted function "${name}".`,
            { successPath: "/lambda" },
          );
          setDeleting(false);
          if (done.ok) {
            await invalidate("/api/lambda/functions");
            router.push("/lambda");
          }
        }}
      />
    </SpaceBetween>
  );
}

function CodeTab(props: {
  name: string;
  details: FunctionDetails;
  testing: boolean;
  onTest: () => void;
  onDeployed: () => void;
}) {
  const run = useAction();
  const editable = props.details.files.filter((f) => f.content !== null);
  const [selectedPath, setSelectedPath] = useState(editable[0]?.path ?? "");
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [deploying, setDeploying] = useState(false);
  const [zipOpen, setZipOpen] = useState(false);

  const file = props.details.files.find((f) => f.path === selectedPath);
  const value = edits[selectedPath] ?? file?.content ?? "";
  const changed = Object.entries(edits).some(([p, c]) => c !== props.details.files.find((f) => f.path === p)?.content);

  async function deploy() {
    setDeploying(true);
    const done = await run(
      () =>
        api(`/api/lambda/functions/${props.name}/code`, {
          method: "PUT",
          body: JSON.stringify({ files: edits }),
        }),
      `Deployed new code to "${props.name}".`,
    );
    setDeploying(false);
    if (done.ok) props.onDeployed();
  }

  return (
    <Container
      header={
        <Header
          variant="h2"
          description="Edit the code and choose Deploy to save it. Test runs the deployed version."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => setZipOpen(true)} iconName="upload">
                Upload from .zip file
              </Button>
              <Button onClick={props.onTest} loading={props.testing} disabled={changed}>
                Test
              </Button>
              <Button variant="primary" onClick={deploy} loading={deploying} disabled={!changed}>
                Deploy
              </Button>
            </SpaceBetween>
          }
        >
          Code source
        </Header>
      }
    >
      <SpaceBetween size="s">
        {props.details.codeError && <StatusIndicator type="error">{props.details.codeError}</StatusIndicator>}
        {changed && <StatusIndicator type="info">You have changes that aren&apos;t deployed yet.</StatusIndicator>}
        {props.details.files.length > 1 && (
          <Select
            ariaLabel="File"
            selectedOption={{ value: selectedPath, label: selectedPath }}
            onChange={({ detail }) => setSelectedPath(detail.selectedOption.value ?? "")}
            options={props.details.files.map((f) => ({
              value: f.path,
              label: f.path,
              description: formatBytes(f.size),
              disabled: f.content === null,
              disabledReason: "Binary or large files can't be edited here.",
            }))}
          />
        )}
        {file ? (
          <CodeEditor
            ariaLabel={`Code: ${file.path}`}
            value={value}
            readOnly={file.content === null}
            onChange={(next) => setEdits((all) => ({ ...all, [file.path]: next }))}
            rows={22}
          />
        ) : (
          <Box color="text-body-secondary">This function has no files that can be edited here.</Box>
        )}
      </SpaceBetween>
      <ZipUploadModal
        visible={zipOpen}
        name={props.name}
        onDismiss={() => setZipOpen(false)}
        onDone={() => {
          setZipOpen(false);
          props.onDeployed();
        }}
      />
    </Container>
  );
}

function ZipUploadModal(props: { visible: boolean; name: string; onDismiss: () => void; onDone: () => void }) {
  const run = useAction();
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  return (
    <Modal
      visible={props.visible}
      onDismiss={props.onDismiss}
      header="Upload a .zip file"
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={props.onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={files.length === 0}
              loading={busy}
              onClick={async () => {
                setBusy(true);
                const form = new FormData();
                form.set("zip", files[0]);
                const done = await run(
                  () => api(`/api/lambda/functions/${props.name}/code`, { method: "PUT", body: form }),
                  `Deployed ${files[0].name} to "${props.name}".`,
                  { inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  setFiles([]);
                  setError(null);
                  props.onDone();
                } else setError(done.error);
              }}
            >
              Save
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <ActionErrorAlert error={error} />
        <FormField
          label=".zip file"
          description="Replaces all of the function's code. The handler file must be at the top level of the .zip."
          constraintText="Up to 50 MB."
        >
          <FileUpload
            value={files}
            accept=".zip,application/zip"
            onChange={({ detail }) => setFiles(detail.value)}
            showFileSize
            i18nStrings={{
              uploadButtonText: () => "Choose file",
              dropzoneText: () => "Drop a .zip file to upload",
              removeFileAriaLabel: () => "Remove file",
              errorIconAriaLabel: "Error",
              warningIconAriaLabel: "Warning",
            }}
          />
        </FormField>
      </SpaceBetween>
    </Modal>
  );
}

function TestTab(props: { event: string; onEventChange: (event: string) => void; testing: boolean; onTest: () => void }) {
  const [template, setTemplate] = useState(EVENT_TEMPLATES[0].id);
  const invalid = useMemo(() => {
    try {
      JSON.parse(props.event);
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  }, [props.event]);

  return (
    <Container
      header={
        <Header
          variant="h2"
          description="A test event is the JSON your function receives as its event argument."
          actions={
            <Button variant="primary" onClick={props.onTest} loading={props.testing} disabled={!!invalid}>
              Test
            </Button>
          }
        >
          Test event
        </Header>
      }
    >
      <SpaceBetween size="m">
        <FormField label="Template" description="Start from an example event, then edit it.">
          <Select
            selectedOption={{ value: template, label: EVENT_TEMPLATES.find((t) => t.id === template)?.label }}
            onChange={({ detail }) => {
              const next = EVENT_TEMPLATES.find((t) => t.id === detail.selectedOption.value)!;
              setTemplate(next.id);
              props.onEventChange(pretty(next.event));
            }}
            options={EVENT_TEMPLATES.map((t) => ({ value: t.id, label: t.label }))}
          />
        </FormField>
        <FormField label="Event JSON" errorText={invalid ? `Invalid JSON: ${invalid}` : undefined}>
          <CodeEditor ariaLabel="Event JSON" value={props.event} onChange={props.onEventChange} rows={14} />
        </FormField>
      </SpaceBetween>
    </Container>
  );
}

function ExecutionResult({ result, functionName }: { result: InvokeResult; functionName: string }) {
  const failed = Boolean(result.functionError);
  const [view, setView] = useState("response");
  return (
    <Container
      header={
        <Header
          variant="h2"
          description={`Request ID ${result.requestId ?? "-"} · ${result.durationMs} ms round trip`}
        >
          Execution result:{" "}
          {failed ? (
            <StatusIndicator type="error">failed ({result.functionError})</StatusIndicator>
          ) : (
            <StatusIndicator type="success">succeeded</StatusIndicator>
          )}
        </Header>
      }
    >
      <SpaceBetween size="s">
        <SegmentedControl
          selectedId={view}
          onChange={({ detail }) => setView(detail.selectedId)}
          label="Result view"
          options={[
            { id: "response", text: "Response" },
            { id: "logs", text: "Function logs" },
          ]}
        />
        {view === "response" ? (
          <CodeBlock label="Response" code={prettyIfJson(result.response) || "(empty)"} />
        ) : (
          <CodeBlock label="Function logs" code={result.logs || "(no log output)"} />
        )}
        <ExpandableSection headerText="About these results" variant="footer">
          <Box variant="small">
            The logs are the last 4 KB the function wrote, returned with the invoke because the console asked for
            them (<code>--log-type Tail</code>). The full logs of every invocation are also in CloudWatch Logs, in
            the log group <code>/aws/lambda/{functionName}</code>.
          </Box>
        </ExpandableSection>
      </SpaceBetween>
    </Container>
  );
}

function ConfigurationTab(props: { name: string; config: FunctionSummary; onSaved: () => void }) {
  const run = useAction();
  const router = useRouter();
  const [editing, setEditing] = useState<"general" | "env" | null>(null);
  const roleName = props.config.role?.split("/").pop();
  const env = Object.entries(props.config.environment).map(([key, value]) => ({ key, value }));

  return (
    <SpaceBetween size="l">
      <Container
        header={
          <Header variant="h2" actions={<Button onClick={() => setEditing("general")}>Edit</Button>}>
            General configuration
          </Header>
        }
      >
        <ColumnLayout columns={4} variant="text-grid">
          <div>
            <Box variant="awsui-key-label">Memory</Box>
            {props.config.memorySize} MB
          </div>
          <div>
            <Box variant="awsui-key-label">Timeout</Box>
            {props.config.timeout} sec
          </div>
          <div>
            <Box variant="awsui-key-label">Handler</Box>
            {props.config.handler}
          </div>
          <div>
            <Box variant="awsui-key-label">Description</Box>
            {props.config.description ?? "-"}
          </div>
        </ColumnLayout>
      </Container>

      <Table
        header={
          <Header
            variant="h2"
            counter={`(${env.length})`}
            description="Key/value pairs your code can read, for example process.env.STAGE or os.environ['STAGE']."
            actions={<Button onClick={() => setEditing("env")}>Edit</Button>}
          >
            Environment variables
          </Header>
        }
        items={env}
        columnDefinitions={[
          { id: "key", header: "Key", cell: (e) => e.key },
          { id: "value", header: "Value", cell: (e) => e.value },
        ]}
        empty={<Box textAlign="center" color="inherit">No environment variables.</Box>}
      />

      <Container header={<Header variant="h2">Permissions</Header>}>
        <Box variant="awsui-key-label">Execution role</Box>
        {roleName ? (
          <Link
            href={`/iam/roles/details/${roleName}`}
            onFollow={(e) => {
              e.preventDefault();
              router.push(`/iam/roles/details/${roleName}`);
            }}
          >
            {roleName}
          </Link>
        ) : (
          "-"
        )}
      </Container>

      {editing === "general" && (
        <GeneralConfigModal
          config={props.config}
          onDismiss={() => setEditing(null)}
          onSave={async (changes) => {
            const done = await run(
              () =>
                api(`/api/lambda/functions/${props.name}/configuration`, {
                  method: "PATCH",
                  body: JSON.stringify(changes),
                }),
              "Saved the general configuration.",
              { inlineError: true },
            );
            if (done.ok) {
              setEditing(null);
              props.onSaved();
            }
            return done;
          }}
        />
      )}
      {editing === "env" && (
        <EnvironmentModal
          initial={env}
          onDismiss={() => setEditing(null)}
          onSave={async (environment) => {
            const done = await run(
              () =>
                api(`/api/lambda/functions/${props.name}/configuration`, {
                  method: "PATCH",
                  body: JSON.stringify({ environment }),
                }),
              "Saved the environment variables.",
              { inlineError: true },
            );
            if (done.ok) {
              setEditing(null);
              props.onSaved();
            }
            return done;
          }}
        />
      )}
    </SpaceBetween>
  );
}

function GeneralConfigModal(props: {
  config: FunctionSummary;
  onDismiss: () => void;
  onSave: (changes: {
    memorySize: number;
    timeout: number;
    description: string;
    handler: string;
  }) => Promise<ActionResult<unknown>>;
}) {
  const [error, setError] = useState<ActionError | null>(null);
  const [memory, setMemory] = useState(String(props.config.memorySize ?? 128));
  const [timeout, setTimeoutValue] = useState(String(props.config.timeout ?? 3));
  const [description, setDescription] = useState(props.config.description ?? "");
  const [handler, setHandler] = useState(props.config.handler ?? "");
  const [saving, setSaving] = useState(false);

  const memoryError = /^\d+$/.test(memory) && +memory >= 128 && +memory <= 10240 ? null : "Enter 128 to 10240 MB.";
  const timeoutError = /^\d+$/.test(timeout) && +timeout >= 1 && +timeout <= 900 ? null : "Enter 1 to 900 seconds.";
  const handlerError = handler.trim() ? null : "Enter a handler.";

  return (
    <Modal
      visible
      onDismiss={props.onDismiss}
      header="Edit general configuration"
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={props.onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={saving}
              disabled={!!(memoryError || timeoutError || handlerError)}
              onClick={async () => {
                setSaving(true);
                const done = await props.onSave({ memorySize: +memory, timeout: +timeout, description, handler: handler.trim() });
                setSaving(false);
                if (!done.ok) setError(done.error);
              }}
            >
              Save
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <ActionErrorAlert error={error} />
        <FormField label="Description" constraintText="Up to 256 characters.">
          <Input value={description} onChange={({ detail }) => setDescription(detail.value.slice(0, 256))} />
        </FormField>
        <FormField label="Memory (MB)" description="Lambda gives CPU in proportion to memory." errorText={memoryError}>
          <Input value={memory} inputMode="numeric" onChange={({ detail }) => setMemory(detail.value)} />
        </FormField>
        <FormField label="Timeout (seconds)" description="How long the function may run per invocation." errorText={timeoutError}>
          <Input value={timeout} inputMode="numeric" onChange={({ detail }) => setTimeoutValue(detail.value)} />
        </FormField>
        <FormField
          label="Handler"
          description="file.function, for example index.handler or lambda_function.lambda_handler."
          errorText={handlerError}
        >
          <Input value={handler} onChange={({ detail }) => setHandler(detail.value)} />
        </FormField>
      </SpaceBetween>
    </Modal>
  );
}

function EnvironmentModal(props: {
  initial: { key: string; value: string }[];
  onDismiss: () => void;
  onSave: (environment: Record<string, string>) => Promise<ActionResult<unknown>>;
}) {
  const [items, setItems] = useState(props.initial);
  const [error, setError] = useState<ActionError | null>(null);
  const [saving, setSaving] = useState(false);
  const errors = items.map((item, i) => {
    if (envKeyError(item.key)) return envKeyError(item.key);
    if (items.findIndex((other) => other.key === item.key) !== i) return "Keys must be unique.";
    return null;
  });

  return (
    <Modal
      visible
      size="large"
      onDismiss={props.onDismiss}
      header="Edit environment variables"
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={props.onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={saving}
              disabled={errors.some(Boolean)}
              onClick={async () => {
                setSaving(true);
                const done = await props.onSave(Object.fromEntries(items.map((i) => [i.key, i.value])));
                setSaving(false);
                if (!done.ok) setError(done.error);
              }}
            >
              Save
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <ActionErrorAlert error={error} />
      <AttributeEditor
        items={items}
        addButtonText="Add environment variable"
        removeButtonText="Remove"
        empty="No environment variables."
        onAddButtonClick={() => setItems((all) => [...all, { key: "", value: "" }])}
        onRemoveButtonClick={({ detail }) => setItems((all) => all.filter((_, i) => i !== detail.itemIndex))}
        definition={[
          {
            label: "Key",
            control: (item, i) => (
              <Input
                value={item.key}
                onChange={({ detail }) => setItems((all) => all.map((x, j) => (j === i ? { ...x, key: detail.value } : x)))}
              />
            ),
            errorText: (_item, i) => errors[i],
          },
          {
            label: "Value",
            control: (item, i) => (
              <Input
                value={item.value}
                onChange={({ detail }) => setItems((all) => all.map((x, j) => (j === i ? { ...x, value: detail.value } : x)))}
              />
            ),
          },
        ]}
      />
    </Modal>
  );
}
