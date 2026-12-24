"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Modal from "@cloudscape-design/components/modal";
import SideNavigation from "@cloudscape-design/components/side-navigation";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { refreshFunction } from "@/components/lambda";
import { useAction } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import {
  durationLabel,
  roleNameOf,
  type FunctionConfig,
  type FunctionSettings,
  type PolicyStatement,
  type ProvisionedConfig,
  type Trigger,
} from "@/lib/lambda";
import { groupHref, streamHref } from "@/lib/logs";

export const CONFIG_SECTIONS = [
  { id: "general", text: "General configuration" },
  { id: "triggers", text: "Triggers" },
  { id: "permissions", text: "Permissions" },
  { id: "destinations", text: "Destinations" },
  { id: "url", text: "Function URL" },
  { id: "environment", text: "Environment variables" },
  { id: "tags", text: "Tags" },
  { id: "monitoring", text: "Monitoring and operations tools" },
  { id: "concurrency", text: "Concurrency and recursion detection" },
  { id: "async", text: "Asynchronous invocation" },
] as const;

/** Sections a published version shows: its settings are fixed. */
const VERSION_SECTIONS = ["general", "environment", "monitoring"];

export function ConfigurationTab(props: {
  config: FunctionConfig;
  settings?: FunctionSettings;
  section: string;
  onSection: (id: string) => void;
  qualifier?: string;
}) {
  const sections = props.qualifier ? CONFIG_SECTIONS.filter((s) => VERSION_SECTIONS.includes(s.id)) : CONFIG_SECTIONS;
  const section = sections.some((s) => s.id === props.section) ? props.section : "general";
  return (
    <Grid gridDefinition={[{ colspan: { default: 12, s: 3 } }, { colspan: { default: 12, s: 9 } }]}>
      <SideNavigation
        activeHref={`#${section}`}
        items={sections.map((s) => ({ type: "link" as const, text: s.text, href: `#${s.id}` }))}
        onFollow={(e) => {
          e.preventDefault();
          props.onSection(e.detail.href.slice(1));
        }}
      />
      <Section {...props} section={section} />
    </Grid>
  );
}

function Section(props: { config: FunctionConfig; settings?: FunctionSettings; section: string; qualifier?: string }) {
  const { config, settings } = props;
  const readOnly = Boolean(props.qualifier);
  const router = useRouter();
  const edit = (page: string) => router.push(`/lambda/functions/${config.name}/${page}`);
  const editButton = (page: string, label = "Edit") => !readOnly && <Button onClick={() => edit(page)}>{label}</Button>;
  if (!settings && !readOnly) return <StatusIndicator type="loading">Loading configuration</StatusIndicator>;

  switch (props.section) {
    case "general":
      return (
        <Container header={<Header variant="h2" actions={editButton("edit-general")}>General configuration</Header>}>
          <ColumnLayout columns={3} variant="text-grid">
            <Field label="Description">{config.description || "-"}</Field>
            <Field label="Memory">{`${config.memorySize} MB`}</Field>
            <Field label="Ephemeral storage">{`${config.ephemeralStorage} MB`}</Field>
            <Field label="Timeout">{durationLabel(config.timeout)}</Field>
            <Field label="SnapStart">None</Field>
          </ColumnLayout>
        </Container>
      );
    case "triggers":
      return <TriggersSection name={config.name} triggers={settings!.triggers} />;
    case "permissions":
      return <PermissionsSection config={config} statements={settings!.policy} />;
    case "destinations":
      return <DestinationsSection name={config.name} settings={settings!} />;
    case "url":
      return <UrlSection name={config.name} settings={settings!} />;
    case "environment": {
      const vars = Object.entries(config.environment).map(([key, value]) => ({ key, value }));
      return (
        <Table
          items={vars}
          header={
            <Header counter={`(${vars.length})`} description="You can set environment variables that your function code can read." actions={editButton("edit-environment")}>
              Environment variables
            </Header>
          }
          columnDefinitions={[
            { id: "key", header: "Key", cell: (v) => v.key },
            { id: "value", header: "Value", cell: (v) => v.value },
          ]}
          empty={<Box textAlign="center" color="inherit">No environment variables</Box>}
        />
      );
    }
    case "tags":
      return (
        <Table
          items={settings!.tags}
          header={
            <Header counter={`(${settings!.tags.length})`} actions={editButton("edit-tags", "Manage tags")}>
              Tags
            </Header>
          }
          columnDefinitions={[
            { id: "key", header: "Key", cell: (t) => t.key },
            { id: "value", header: "Value", cell: (t) => t.value || "-" },
          ]}
          empty={<Box textAlign="center" color="inherit">No tags</Box>}
        />
      );
    case "monitoring":
      return (
        <Container header={<Header variant="h2" actions={editButton("edit-logging")}>Logging configuration</Header>}>
          <ColumnLayout columns={2} variant="text-grid">
            <Field label="Log format">{config.logging.format}</Field>
            <Field label="Log group">
              <ConsoleLink href={groupHref(config.logging.group)}>{config.logging.group}</ConsoleLink>
            </Field>
            {config.logging.format === "JSON" && <Field label="Application log level">{config.logging.applicationLevel ?? "-"}</Field>}
            {config.logging.format === "JSON" && <Field label="System log level">{config.logging.systemLevel ?? "-"}</Field>}
          </ColumnLayout>
        </Container>
      );
    case "concurrency":
      return <ConcurrencySection name={config.name} settings={settings!} />;
    case "async": {
      const a = settings!.async;
      return (
        <Container header={<Header variant="h2" actions={editButton("edit-async")}>Asynchronous invocation</Header>}>
          <ColumnLayout columns={2} variant="text-grid">
            <Field label="Maximum age of event">{durationLabel(a?.maximumEventAgeSeconds ?? 21600)}</Field>
            <Field label="Retry attempts">{a?.retryAttempts ?? 2}</Field>
          </ColumnLayout>
        </Container>
      );
    }
    default:
      return null;
  }
}

/** Runs a change from a Configuration section, then refreshes the function page. */
function useChange(name: string) {
  const run = useAction();
  return async (call: () => Promise<unknown>, success: string) => {
    const done = await run(call, success);
    if (done.ok) await refreshFunction(name);
    return done.ok;
  };
}

function TriggersSection({ name, triggers }: { name: string; triggers: Trigger[] }) {
  const router = useRouter();
  const change = useChange(name);
  const [selected, setSelected] = useState<Trigger[]>([]);
  const [deleting, setDeleting] = useState(false);
  return (
    <>
      <Table
        items={triggers}
        trackBy="id"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={`(${triggers.length})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!selected.length} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button onClick={() => router.push(`/lambda/functions/${name}/add-trigger`)}>Add trigger</Button>
              </SpaceBetween>
            }
          >
            Triggers
          </Header>
        }
        columnDefinitions={[
          {
            id: "trigger",
            header: "Trigger",
            cell: (t) => (
              <SpaceBetween size="xxs">
                <Box variant="strong">{`${t.source}: ${t.name}`}</Box>
                <Box variant="small">{t.arn}</Box>
                {t.details.map((d) => (
                  <Box key={d.label} variant="small">{`${d.label}: ${d.value}`}</Box>
                ))}
              </SpaceBetween>
            ),
          },
          { id: "state", header: "State", cell: (t) => <StatusIndicator type={t.state === "Enabled" ? "success" : t.state === "Disabled" ? "stopped" : "in-progress"}>{t.state}</StatusIndicator> },
        ]}
        empty={<Box textAlign="center" color="inherit">No triggers</Box>}
      />
      <ConfirmModal
        visible={deleting}
        title="Delete trigger"
        confirmLabel="Delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const t = selected[0];
          const ok = await change(
            () => api(`/api/lambda/functions/${name}/triggers?id=${encodeURIComponent(t.id)}`, { method: "DELETE" }),
            `Successfully deleted the trigger ${t.source}: ${t.name}.`,
          );
          if (ok) {
            setDeleting(false);
            setSelected([]);
          }
        }}
      >
        <Box>
          Delete the {selected[0]?.source} trigger <b>{selected[0]?.name}</b>? The function stops receiving its events.
          {selected[0]?.source === "S3" && " The bucket notification and the permission it added are removed."}
        </Box>
      </ConfirmModal>
    </>
  );
}

function PermissionsSection({ config, statements }: { config: FunctionConfig; statements: PolicyStatement[] }) {
  const router = useRouter();
  const change = useChange(config.name);
  const [selected, setSelected] = useState<PolicyStatement[]>([]);
  const [viewing, setViewing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const role = roleNameOf(config.role);
  const policy = { Version: "2012-10-17", Id: "default", Statement: statements.map((s) => s.json) };
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Execution role</Header>}>
        <Field label="Role name">
          <ConsoleLink href={`/iam/roles/details/${encodeURIComponent(role)}`}>{role}</ConsoleLink>
        </Field>
      </Container>
      <Table
        items={statements}
        trackBy="sid"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={`(${statements.length})`}
            description="Resource-based policies grant other AWS accounts and services permissions to access your Lambda resources."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!statements.length} onClick={() => setViewing(true)}>
                  View policy
                </Button>
                <Button disabled={!selected.length} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button onClick={() => router.push(`/lambda/functions/${config.name}/add-permission`)}>Add permissions</Button>
              </SpaceBetween>
            }
          >
            Resource-based policy statements
          </Header>
        }
        columnDefinitions={[
          { id: "sid", header: "Statement ID", cell: (s) => s.sid },
          { id: "principal", header: "Principal", cell: (s) => s.principal },
          { id: "conditions", header: "Conditions", cell: (s) => s.conditions || "-" },
          { id: "action", header: "Action", cell: (s) => s.action },
        ]}
        empty={<Box textAlign="center" color="inherit">No statements</Box>}
      />
      <Modal visible={viewing} header="Resource-based policy" size="large" onDismiss={() => setViewing(false)}>
        <CodeBlock label="Policy" code={JSON.stringify(policy, null, 2)} />
      </Modal>
      <ConfirmModal
        visible={deleting}
        title="Delete statement"
        confirmLabel="Delete"
        confirmPhrase="delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const ok = await change(
            () => api(`/api/lambda/functions/${config.name}/permissions?sid=${encodeURIComponent(selected[0].sid)}`, { method: "DELETE" }),
            `Successfully deleted the statement ${selected[0].sid}.`,
          );
          if (ok) {
            setDeleting(false);
            setSelected([]);
          }
        }}
      >
        <Box>
          Delete the statement <b>{selected[0]?.sid}</b>? The principal loses the access it granted.
        </Box>
      </ConfirmModal>
    </SpaceBetween>
  );
}

const destinationType = (arn: string) =>
  arn.startsWith("arn:aws:sqs:") ? "SQS queue" : arn.startsWith("arn:aws:sns:") ? "SNS topic" : arn.startsWith("arn:aws:lambda:") ? "Lambda function" : "EventBridge event bus";

function DestinationsSection({ name, settings }: { name: string; settings: FunctionSettings }) {
  const router = useRouter();
  const change = useChange(name);
  const rows = settings.async?.destinations ?? [];
  const [selected, setSelected] = useState<typeof rows>([]);
  return (
    <Table
      items={rows}
      trackBy="condition"
      selectionType="single"
      selectedItems={selected}
      onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
      header={
        <Header
          counter={`(${rows.length})`}
          description="Send a record of each asynchronous invocation to another service."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                disabled={!selected.length}
                onClick={async () => {
                  const ok = await change(
                    () => api(`/api/lambda/functions/${name}/settings`, { method: "PUT", body: JSON.stringify({ setting: "removeDestination", value: selected[0].condition }) }),
                    "Successfully removed the destination.",
                  );
                  if (ok) setSelected([]);
                }}
              >
                Remove
              </Button>
              <Button onClick={() => router.push(`/lambda/functions/${name}/add-destination`)}>Add destination</Button>
            </SpaceBetween>
          }
        >
          Destinations
        </Header>
      }
      columnDefinitions={[
        { id: "source", header: "Source", cell: () => "Asynchronous invocation" },
        { id: "condition", header: "Condition", cell: (d) => (d.condition === "OnSuccess" ? "On success" : "On failure") },
        { id: "type", header: "Destination type", cell: (d) => destinationType(d.arn) },
        { id: "destination", header: "Destination", cell: (d) => d.arn },
      ]}
      empty={<Box textAlign="center" color="inherit">No destinations</Box>}
    />
  );
}

function UrlSection({ name, settings }: { name: string; settings: FunctionSettings }) {
  const router = useRouter();
  const change = useChange(name);
  const [deleting, setDeleting] = useState(false);
  const url = settings.url;
  if (!url) {
    return (
      <Container
        header={
          <Header variant="h2" actions={<Button onClick={() => router.push(`/lambda/functions/${name}/function-url`)}>Create function URL</Button>}>
            Function URL
          </Header>
        }
      >
        <Box textAlign="center" color="inherit">
          <b>No Function URL</b>
          <Box color="inherit">No Function URL is configured.</Box>
        </Box>
      </Container>
    );
  }
  return (
    <Container
      header={
        <Header
          variant="h2"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => setDeleting(true)}>Delete</Button>
              <Button onClick={() => router.push(`/lambda/functions/${name}/function-url`)}>Edit</Button>
            </SpaceBetween>
          }
        >
          Function URL
        </Header>
      }
    >
      <SpaceBetween size="l">
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Function URL">
            <CopyToClipboard variant="inline" textToCopy={url.url} copySuccessText="Function URL copied" copyErrorText="Couldn't copy" />
          </Field>
          <Field label="Auth type">{url.authType}</Field>
          <Field label="Invoke mode">{url.invokeMode}</Field>
        </ColumnLayout>
        {url.cors && (
          <ColumnLayout columns={3} variant="text-grid">
            <Field label="Allow origin">{url.cors.allowOrigins.join(", ") || "-"}</Field>
            <Field label="Allow methods">{url.cors.allowMethods.join(", ") || "-"}</Field>
            <Field label="Allow headers">{url.cors.allowHeaders.join(", ") || "-"}</Field>
            <Field label="Expose headers">{url.cors.exposeHeaders.join(", ") || "-"}</Field>
            <Field label="Max age">{url.cors.maxAge ?? 0}</Field>
            <Field label="Allow credentials">{url.cors.allowCredentials ? "True" : "False"}</Field>
          </ColumnLayout>
        )}
        <Box variant="small" color="text-body-secondary">
          The URL is served by AWS Emulator over HTTPS with its own certificate, so tools such as curl need the
          emulator&apos;s CA file.
        </Box>
      </SpaceBetween>
      <ConfirmModal
        visible={deleting}
        title="Delete function URL"
        confirmLabel="Delete"
        confirmPhrase="delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const ok = await change(
            () => api(`/api/lambda/functions/${name}/settings`, { method: "PUT", body: JSON.stringify({ setting: "url", value: null }) }),
            "Successfully deleted the function URL.",
          );
          if (ok) setDeleting(false);
        }}
      >
        <Box>Deleting the function URL means the URL can no longer invoke the function. A new URL would get a different address.</Box>
      </ConfirmModal>
    </Container>
  );
}

function ConcurrencySection({ name, settings }: { name: string; settings: FunctionSettings }) {
  const router = useRouter();
  const change = useChange(name);
  const [selected, setSelected] = useState<ProvisionedConfig[]>([]);
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2" actions={<Button onClick={() => router.push(`/lambda/functions/${name}/edit-concurrency`)}>Edit</Button>}>Concurrency</Header>}>
        <ColumnLayout columns={2} variant="text-grid">
          <Field label="Function concurrency">
            {settings.reservedConcurrency === null ? "Use unreserved account concurrency" : `Reserved concurrency: ${settings.reservedConcurrency}`}
          </Field>
          <Field label="Unreserved account concurrency">{settings.unreservedAccountConcurrency}</Field>
        </ColumnLayout>
      </Container>
      <Container header={<Header variant="h2" actions={<Button onClick={() => router.push(`/lambda/functions/${name}/edit-recursion`)}>Edit</Button>}>Recursive loop detection</Header>}>
        <Field label="Recursive loop">{settings.recursiveLoop === "Terminate" ? "Terminate recursive loops" : "Allow recursive loops"}</Field>
      </Container>
      <Table
        items={settings.provisioned}
        trackBy="qualifier"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={`(${settings.provisioned.length})`}
            description="Provisioned concurrency keeps instances of a version or alias initialized and ready to respond."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button
                  disabled={!selected.length}
                  onClick={async () => {
                    const ok = await change(
                      () => api(`/api/lambda/functions/${name}/settings`, { method: "PUT", body: JSON.stringify({ setting: "provisioned", value: { qualifier: selected[0].qualifier, value: null } }) }),
                      `Successfully deleted the provisioned concurrency configuration for ${selected[0].qualifier}.`,
                    );
                    if (ok) setSelected([]);
                  }}
                >
                  Delete
                </Button>
                <Button onClick={() => router.push(`/lambda/functions/${name}/add-provisioned`)}>Add configuration</Button>
              </SpaceBetween>
            }
          >
            Provisioned concurrency configurations
          </Header>
        }
        columnDefinitions={[
          { id: "qualifier", header: "Qualifier", cell: (p) => p.qualifier },
          { id: "type", header: "Type", cell: (p) => (/^\d+$/.test(p.qualifier) ? "Version" : "Alias") },
          { id: "requested", header: "Provisioned concurrency", cell: (p) => p.requested },
          { id: "status", header: "Status", cell: (p) => <StatusIndicator type={p.status === "READY" ? "success" : p.status === "FAILED" ? "error" : "in-progress"}>{p.status}</StatusIndicator> },
        ]}
        empty={<Box textAlign="center" color="inherit">No provisioned concurrency configurations</Box>}
      />
    </SpaceBetween>
  );
}

interface Stream {
  name: string;
  firstEventAt?: string;
  lastEventAt?: string;
}

/** The Monitor tab: the function's logs in CloudWatch Logs. */
export function MonitorTab({ config }: { config: FunctionConfig }) {
  const group = config.logging.group;
  const { data, error, isLoading, mutate } = useApi<{ streams: Stream[] }>(`/api/logs/streams?group=${encodeURIComponent(group)}`);
  const router = useRouter();
  const missing = error && /does not exist|ResourceNotFound/i.test(error.message);
  return (
    <Table
      loading={isLoading}
      items={data?.streams ?? []}
      header={
        <Header
          description={`Each invocation's logs go to the log group ${group}, in a log stream per instance of the function.`}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
              <Button onClick={() => router.push(groupHref(group))}>
                View CloudWatch logs
              </Button>
            </SpaceBetween>
          }
        >
          Recent invocations
        </Header>
      }
      columnDefinitions={[
        { id: "stream", header: "Log stream", cell: (s) => <ConsoleLink href={streamHref(group, s.name)}>{s.name}</ConsoleLink> },
        { id: "last", header: "Last event time", cell: (s) => formatDate(s.lastEventAt) },
        { id: "first", header: "First event time", cell: (s) => formatDate(s.firstEventAt) },
      ]}
      empty={
        <Box textAlign="center" color="inherit">
          {missing
            ? "No logs yet. The log group is created the first time the function runs, if its execution role allows writing logs."
            : error
              ? error.message
              : "No log streams"}
        </Box>
      }
    />
  );
}
