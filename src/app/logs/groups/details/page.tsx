"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import FormField from "@cloudscape-design/components/form-field";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { LogEventsTable, type LogEventRow } from "@/components/logs";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import RetentionSelect from "@/components/RetentionSelect";
import { api } from "@/lib/api";
import { formatBytes, formatDate } from "@/lib/format";
import { groupHref, retentionLabel, streamHref, TIME_RANGES } from "@/lib/logs";

interface Group {
  name: string;
  arn?: string;
  retentionDays?: number;
  storedBytes?: number;
  createdAt?: string;
}

interface Stream {
  name: string;
  firstEventAt?: string;
  lastEventAt?: string;
  createdAt?: string;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <div>{children}</div>
    </div>
  );
}

function GroupDetails() {
  const name = useSearchParams().get("name") ?? "";
  const router = useRouter();
  const run = useAction();
  useBreadcrumbs([
    { text: "CloudWatch Logs", href: "/logs/groups" },
    { text: "Log groups", href: "/logs/groups" },
    { text: name, href: groupHref(name) },
  ]);
  const apiPath = `/api/logs/group?name=${encodeURIComponent(name)}`;
  const { data, error, isLoading, mutate } = useApi<Group>(name ? apiPath : null);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (!name) return <StatusIndicator type="error">No log group given.</StatusIndicator>;
  if (isLoading) return <StatusIndicator type="loading">Loading log group</StatusIndicator>;
  if (error || !data) return <StatusIndicator type="error">{error?.message ?? "Log group not found."}</StatusIndicator>;

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <ButtonDropdown
              items={[
                { id: "retention", text: "Edit retention setting" },
                { id: "delete", text: "Delete log group" },
              ]}
              onItemClick={({ detail }) => (detail.id === "retention" ? setEditing(true) : setDeleting(true))}
            >
              Actions
            </ButtonDropdown>
            <Button onClick={() => router.push(`/logs/insights?group=${encodeURIComponent(name)}`)}>
              View in Logs Insights
            </Button>
          </SpaceBetween>
        }
      >
        {name}
      </Header>
      <Container header={<Header variant="h2">Log group details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Retention">{retentionLabel(data.retentionDays)}</Field>
          <Field label="Creation time">{formatDate(data.createdAt)}</Field>
          <Field label="Stored bytes">{formatBytes(data.storedBytes ?? 0)}</Field>
          <Field label="ARN">
            <CopyToClipboard variant="inline" textToCopy={data.arn ?? ""} copySuccessText="ARN copied" copyErrorText="Couldn't copy" />
          </Field>
        </ColumnLayout>
      </Container>
      <Tabs
        tabs={[
          { id: "streams", label: "Log streams", content: <Streams group={name} /> },
          { id: "search", label: "Search all log streams", content: <SearchGroup group={name} /> },
        ]}
      />
      {editing && (
        <RetentionModal
          group={name}
          current={data.retentionDays ?? 0}
          onDismiss={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            void mutate();
          }}
        />
      )}
      <ConfirmModal
        visible={deleting}
        title="Delete log group"
        confirmLabel="Delete"
        confirmPhrase="delete"
        warning="All log streams and events in this group are deleted. This can't be undone."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(() => api(apiPath, { method: "DELETE" }), `Deleted log group "${name}".`, {
            successPath: "/logs/groups",
          });
          setDeleting(false);
          if (done.ok) {
            await invalidate("/api/logs/groups");
            router.push("/logs/groups");
          }
        }}
      />
    </SpaceBetween>
  );
}

function RetentionModal(props: { group: string; current: number; onDismiss: () => void; onSaved: () => void }) {
  const run = useAction();
  const [days, setDays] = useState(props.current);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  return (
    <Modal
      visible
      header="Edit retention setting"
      onDismiss={props.onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={props.onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                const done = await run(
                  () =>
                    api(`/api/logs/group?name=${encodeURIComponent(props.group)}`, {
                      method: "PATCH",
                      body: JSON.stringify({ retentionDays: days || null }),
                    }),
                  `Set retention to ${retentionLabel(days).toLowerCase()}.`,
                  { inlineError: true },
                );
                setBusy(false);
                if (done.ok) props.onSaved();
                else setFailure(done.error);
              }}
            >
              Save
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <FormField label="Expire events after" description="Events older than this are deleted automatically in AWS.">
          <RetentionSelect value={days} onChange={setDays} />
        </FormField>
        <ActionErrorAlert error={failure} />
      </SpaceBetween>
    </Modal>
  );
}

function Streams({ group }: { group: string }) {
  const run = useAction();
  const base = `/api/logs/streams?group=${encodeURIComponent(group)}`;
  const { data, isLoading, mutate } = useApi<{ streams: Stream[]; nextToken?: string }>(base);
  const [more, setMore] = useState<Stream[]>([]);
  const [token, setToken] = useState<string | undefined>();
  const [selected, setSelected] = useState<Stream[]>([]);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [filter, setFilter] = useState("");
  const nextToken = more.length ? token : data?.nextToken;
  const streams = [...(data?.streams ?? []), ...more].filter((s) => s.name.toLowerCase().includes(filter.toLowerCase()));

  const refresh = async () => {
    setMore([]);
    setToken(undefined);
    setSelected([]);
    await mutate();
  };

  return (
    <>
      <Table
        loading={isLoading}
        loadingText="Loading log streams"
        items={streams}
        trackBy="name"
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={data ? `(${streams.length}${nextToken ? "+" : ""})` : undefined}
            description="Each stream is a sequence of events from one source, such as one Lambda execution environment."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={refresh} />
                <Button disabled={selected.length === 0} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button onClick={() => setCreating(true)}>Create log stream</Button>
              </SpaceBetween>
            }
          >
            Log streams
          </Header>
        }
        filter={
          <Input type="search" value={filter} placeholder="Filter log streams" onChange={({ detail }) => setFilter(detail.value)} />
        }
        columnDefinitions={[
          { id: "name", header: "Log stream", cell: (s) => <ConsoleLink href={streamHref(group, s.name)}>{s.name}</ConsoleLink> },
          { id: "last", header: "Last event time", cell: (s) => formatDate(s.lastEventAt) },
          { id: "first", header: "First event time", cell: (s) => formatDate(s.firstEventAt) },
        ]}
        footer={
          nextToken ? (
            <Box textAlign="center">
              <Button
                variant="inline-link"
                onClick={async () => {
                  const done = await run(() =>
                    api<{ streams: Stream[]; nextToken?: string }>(`${base}&token=${encodeURIComponent(nextToken)}`),
                  );
                  if (done.ok) {
                    setMore((m) => [...m, ...done.value.streams]);
                    setToken(done.value.nextToken);
                  }
                }}
              >
                Load more
              </Button>
            </Box>
          ) : undefined
        }
        empty={
          <Box textAlign="center" color="inherit">
            No log streams.
          </Box>
        }
      />
      {creating && (
        <CreateStreamModal
          group={group}
          onDismiss={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            void refresh();
          }}
        />
      )}
      <ConfirmModal
        visible={deleting && selected.length > 0}
        title="Delete log stream"
        confirmLabel="Delete"
        warning="The stream's events are deleted too."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const stream = selected[0].name;
          await run(
            () =>
              api(`/api/logs/streams?group=${encodeURIComponent(group)}&stream=${encodeURIComponent(stream)}`, {
                method: "DELETE",
              }),
            `Deleted log stream "${stream}".`,
          );
          setDeleting(false);
          await refresh();
        }}
      >
        <Box>
          Delete <b>{selected[0]?.name}</b>?
        </Box>
      </ConfirmModal>
    </>
  );
}

function CreateStreamModal(props: { group: string; onDismiss: () => void; onCreated: () => void }) {
  const run = useAction();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const error = !name ? "Enter a name." : name.length > 512 || /[:*]/.test(name) ? "Up to 512 characters, without : or *." : null;
  return (
    <Modal
      visible
      header="Create log stream"
      onDismiss={props.onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={props.onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={!!error}
              onClick={async () => {
                setBusy(true);
                const done = await run(
                  () => api("/api/logs/streams", { method: "POST", body: JSON.stringify({ group: props.group, stream: name }) }),
                  `Created log stream "${name}".`,
                  { inlineError: true },
                );
                setBusy(false);
                if (done.ok) props.onCreated();
                else setFailure(done.error);
              }}
            >
              Create
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <FormField label="Log stream name" errorText={name ? error : undefined}>
          <Input value={name} autoFocus onChange={({ detail }) => setName(detail.value)} />
        </FormField>
        <ActionErrorAlert error={failure} />
      </SpaceBetween>
    </Modal>
  );
}

function SearchGroup({ group }: { group: string }) {
  const run = useAction();
  const [pattern, setPattern] = useState("");
  const [range, setRange] = useState<string>("all");
  const [events, setEvents] = useState<LogEventRow[] | null>(null);
  const [nextToken, setNextToken] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  async function search(token?: string) {
    setBusy(true);
    const ms = TIME_RANGES.find((r) => r.value === range)?.ms ?? 0;
    const done = await run(() =>
      api<{ events: LogEventRow[]; nextToken?: string }>("/api/logs/search", {
        method: "POST",
        body: JSON.stringify({ group, pattern, startTime: ms ? Date.now() - ms : undefined, nextToken: token }),
      }),
    );
    setBusy(false);
    if (!done.ok) return;
    setEvents((current) => (token ? [...(current ?? []), ...done.value.events] : done.value.events));
    // Stop offering more once a page comes back empty.
    setNextToken(done.value.events.length ? done.value.nextToken : undefined);
  }

  return (
    <SpaceBetween size="l">
      <Container
        header={
          <Header
            variant="h2"
            description={
              <>
                Match terms like <code>ERROR</code>, exclude with <code>-DEBUG</code>, or filter JSON events like{" "}
                <code>{"{ $.level = \"error\" }"}</code>.
              </>
            }
          >
            Filter pattern
          </Header>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <Grid gridDefinition={[{ colspan: 7 }, { colspan: 3 }, { colspan: 2 }]}>
            <Input
              type="search"
              ariaLabel="Filter pattern"
              value={pattern}
              placeholder="Filter events"
              onChange={({ detail }) => setPattern(detail.value)}
            />
            <Select
              ariaLabel="Time range"
              selectedOption={TIME_RANGES.find((r) => r.value === range) ?? null}
              onChange={({ detail }) => setRange(detail.selectedOption.value!)}
              options={TIME_RANGES.map((r) => ({ value: r.value, label: r.label }))}
            />
            <Button variant="primary" loading={busy}>
              Search
            </Button>
          </Grid>
        </form>
      </Container>
      <LogEventsTable
        group={group}
        events={events ?? []}
        header={<Header counter={events ? `(${events.length}${nextToken ? "+" : ""})` : undefined}>Events</Header>}
        empty={events ? "No events match." : "Search to see events from every stream in this group."}
        footer={
          nextToken ? (
            <Box textAlign="center">
              <Button variant="inline-link" loading={busy} onClick={() => search(nextToken)}>
                Load more
              </Button>
            </Box>
          ) : undefined
        }
      />
    </SpaceBetween>
  );
}

export default function LogGroupPage() {
  return (
    <Suspense fallback={<StatusIndicator type="loading">Loading log group</StatusIndicator>}>
      <GroupDetails />
    </Suspense>
  );
}
