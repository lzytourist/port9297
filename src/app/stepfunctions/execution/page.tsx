"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import TextFilter from "@cloudscape-design/components/text-filter";
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { ExecutionStatusBadge, q, refreshSfn, sfnCrumbs, StartExecutionModal } from "@/components/sfn";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { baseMachineArn, eventStep, formatDuration, isTerminal, machineHref, machineNameOf, pretty, stateRows, type ExecutionView, type HistoryEvent, type StateRow } from "@/lib/sfn";

export default function ExecutionPage() {
  return (
    <Suspense>
      <Execution />
    </Suspense>
  );
}

const ROW_STATUS: Record<StateRow["status"], "success" | "error" | "in-progress" | "warning" | "stopped"> = {
  Succeeded: "success",
  Failed: "error",
  "In progress": "in-progress",
  "Caught error": "warning",
  Cancelled: "stopped",
};

function Execution() {
  const params = useSearchParams();
  const run = useAction();
  const arn = params.get("arn") ?? "";
  const [modal, setModal] = useState<"stop" | "redrive" | "start" | null>(null);
  const [view, setView] = useState("table");
  const [selectedState, setSelectedState] = useState<StateRow[]>([]);
  const { data, error } = useApi<ExecutionView>(arn ? `/api/stepfunctions/execution${q(arn)}` : null, {
    refreshInterval: (d?: ExecutionView) => (d && isTerminal(d.execution.status) ? 0 : 1500),
  });
  const machineArn = baseMachineArn(data?.execution.stateMachineArn ?? arn.replace(":execution:", ":stateMachine:"));
  useBreadcrumbs(sfnCrumbs({ text: machineNameOf(machineArn), href: machineHref(machineArn) }, { text: data?.execution.name ?? "Execution", href: "#" }));
  if (error) return <Alert type="error" header="Couldn't load the execution">{error.message}</Alert>;
  if (!data) return <StatusIndicator type="loading">Loading execution</StatusIndicator>;
  const e = data.execution;
  const rows = stateRows(data.events, data.definition);
  const transitions = data.events.filter((x) => /StateEntered$/.test(x.type)).length;
  const duration = e.startedAt && e.stoppedAt ? Date.parse(e.stoppedAt) - Date.parse(e.startedAt) : undefined;
  const failed = e.status === "FAILED" || e.status === "TIMED_OUT" || e.status === "ABORTED";
  const canRedrive = data.machineType === "STANDARD" && failed && e.redriveStatus === "REDRIVABLE";
  const state = selectedState[0] ? rows.find((r) => r.id === selectedState[0].id) : undefined;
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button disabled={isTerminal(e.status)} onClick={() => setModal("stop")}>
              Stop execution
            </Button>
            <Button disabled={!canRedrive} onClick={() => setModal("redrive")}>
              Redrive
            </Button>
            <Button variant="primary" onClick={() => setModal("start")}>
              Start new execution
            </Button>
          </SpaceBetween>
        }
      >
        {e.name}
      </Header>
      {failed && (e.error || e.cause) && (
        <Alert type="error" header={e.error ?? "Execution failed"}>
          {e.cause && <Box variant="code">{e.cause}</Box>}
        </Alert>
      )}
      <Container header={<Header variant="h2">Execution summary</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="Execution status">
            <ExecutionStatusBadge status={e.status} />
          </Field>
          <Field label="State machine">
            <ConsoleLink href={machineHref(machineArn)}>{machineNameOf(machineArn)}</ConsoleLink>
          </Field>
          <Field label="Start time">{formatDate(e.startedAt)}</Field>
          <Field label="End time">{e.stoppedAt ? formatDate(e.stoppedAt) : "-"}</Field>
          <Field label="Duration">{isTerminal(e.status) ? formatDuration(duration) : "In progress"}</Field>
          <Field label="State transitions">{transitions}</Field>
          <Field label="Version or alias">{e.aliasArn ? `Alias ${e.aliasArn.split(":")[7]}` : e.versionArn ? `Version ${e.versionArn.split(":")[7]}` : "-"}</Field>
          <Field label="Redrive count">{e.redriveCount}</Field>
        </ColumnLayout>
        <Box margin={{ top: "m" }} variant="small" color="text-body-secondary">
          {e.arn}
        </Box>
      </Container>
      <Tabs
        tabs={[
          {
            id: "io",
            label: "Execution input and output",
            content: (
              <ColumnLayout columns={2}>
                <CodeBlock label="Input" code={pretty(e.input) || "-"} />
                <CodeBlock label="Output" code={e.output !== undefined ? pretty(e.output) : isTerminal(e.status) ? "No output" : "Not finished yet"} />
              </ColumnLayout>
            ),
          },
          { id: "definition", label: "Definition", content: data.definition ? <CodeBlock label="Definition" code={pretty(data.definition)} /> : <Box color="text-body-secondary">Not available</Box> },
        ]}
      />
      <Tabs
        activeTabId={view}
        onChange={({ detail }) => setView(detail.activeTabId)}
        tabs={[
          {
            id: "table",
            label: "Table view",
            content: (
              <SpaceBetween size="l">
                <Table
                  selectionType="single"
                  trackBy="id"
                  selectedItems={state ? [state] : []}
                  onSelectionChange={({ detail }) => setSelectedState(detail.selectedItems)}
                  items={rows}
                  header={<Header counter={`(${rows.length})`}>States</Header>}
                  empty={<Box textAlign="center">No states ran yet</Box>}
                  columnDefinitions={[
                    { id: "name", header: "Name", cell: (r) => r.name },
                    { id: "type", header: "Type", cell: (r) => r.type },
                    { id: "status", header: "Status", cell: (r) => <StatusIndicator type={ROW_STATUS[r.status]}>{r.status}</StatusIndicator> },
                    { id: "resource", header: "Resource", cell: (r) => r.resource ?? "-" },
                    { id: "after", header: "Started after", cell: (r) => formatDuration(r.startedAfterMs) },
                    { id: "duration", header: "Duration", cell: (r) => formatDuration(r.durationMs) },
                  ]}
                />
                {state && (
                  <Container header={<Header variant="h2" description={`${state.type} state`}>Step details: {state.name}</Header>}>
                    <SpaceBetween size="m">
                      {state.error && (
                        <Alert type="error" header={state.error}>
                          {state.cause}
                        </Alert>
                      )}
                      <ColumnLayout columns={2}>
                        <CodeBlock label="Input" code={pretty(state.input) || "-"} />
                        <CodeBlock label="Output" code={pretty(state.output) || "-"} />
                      </ColumnLayout>
                    </SpaceBetween>
                  </Container>
                )}
              </SpaceBetween>
            ),
          },
          { id: "events", label: "Event view", content: <EventsTable events={data.events} /> },
        ]}
      />
      {modal === "stop" && (
        <ConfirmModal
          visible
          title="Stop execution?"
          confirmLabel="Stop"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const r = await run(() => api(`/api/stepfunctions/execution${q(e.arn)}`, { method: "POST", body: JSON.stringify({ action: "stop" }) }), `Stopped execution ${e.name}.`);
            setModal(null);
            if (r.ok) await refreshSfn();
          }}
        >
          The execution stops with status Aborted.
        </ConfirmModal>
      )}
      {modal === "redrive" && (
        <ConfirmModal
          visible
          title="Redrive execution?"
          confirmLabel="Redrive"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const r = await run(() => api(`/api/stepfunctions/execution${q(e.arn)}`, { method: "POST", body: JSON.stringify({ action: "redrive" }) }), `Successfully redrove execution ${e.name}.`);
            setModal(null);
            if (r.ok) await refreshSfn();
          }}
        >
          The execution restarts from the state that failed, with the same input, skipping the states that succeeded.
        </ConfirmModal>
      )}
      {modal === "start" && <StartExecutionModal arn={e.aliasArn ?? e.versionArn ?? machineArn} type={data.machineType} initialInput={pretty(e.input)} onDismiss={() => setModal(null)} />}
    </SpaceBetween>
  );
}

function EventsTable({ events }: { events: HistoryEvent[] }) {
  const start = events.length ? Date.parse(events[0].timestamp) : 0;
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(events, {
    filtering: {
      filteringFunction: (ev, text) => `${ev.id} ${ev.type} ${eventStep(ev, events) ?? ""}`.toLowerCase().includes(text.toLowerCase()),
      empty: <Box textAlign="center">No events</Box>,
      noMatch: <Box textAlign="center">No events match</Box>,
    },
    pagination: { pageSize: 25 },
    sorting: { defaultState: { sortingColumn: { sortingField: "id" } } },
  });
  return (
    <Table
      {...collectionProps}
      items={items}
      wrapLines
      header={<Header counter={`(${events.length})`}>Events</Header>}
      filter={<TextFilter {...filterProps} filteringPlaceholder="Filter events" countText={`${filteredItemsCount} matches`} />}
      pagination={<Pagination {...paginationProps} />}
      columnDefinitions={[
        { id: "id", header: "ID", sortingField: "id", cell: (ev) => ev.id },
        {
          id: "type",
          header: "Type",
          cell: (ev) => (
            <StatusIndicator type={/Failed|TimedOut|Aborted/.test(ev.type) ? "error" : /Succeeded|Exited/.test(ev.type) ? "success" : "info"} iconAriaLabel={ev.type}>
              {ev.type}
            </StatusIndicator>
          ),
        },
        { id: "step", header: "Step", cell: (ev) => eventStep(ev, events) ?? "-" },
        { id: "after", header: "Started after", cell: (ev) => formatDuration(Date.parse(ev.timestamp) - start) },
        { id: "time", header: "Date and time", cell: (ev) => formatDate(ev.timestamp) },
        {
          id: "details",
          header: "Details",
          cell: (ev) =>
            ev.details ? (
              <ExpandableSection headerText="Details">
                <CodeBlock label={`Event ${ev.id}`} code={JSON.stringify(Object.fromEntries(Object.entries(ev.details).map(([k, v]) => [k, typeof v === "string" ? tryJson(v) : v])), null, 2)} />
              </ExpandableSection>
            ) : (
              "-"
            ),
        },
      ]}
    />
  );
}

function tryJson(v: string): unknown {
  try {
    return v.startsWith("{") || v.startsWith("[") ? JSON.parse(v) : v;
  } catch {
    return v;
  }
}
