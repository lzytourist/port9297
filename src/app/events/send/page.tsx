"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Textarea from "@cloudscape-design/components/textarea";
import CodeEditor from "@/components/CodeEditor";
import { BusSelect, eventsCrumbs } from "@/components/events";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { DEFAULT_BUS, defaultEntry, entryError, MAX_ENTRIES, type EventEntry } from "@/lib/events";

export default function SendEventsPage() {
  return (
    <Suspense>
      <SendEvents />
    </Suspense>
  );
}

interface Result {
  failed: number;
  entries: { eventId?: string; errorCode?: string; errorMessage?: string }[];
}

function SendEvents() {
  useBreadcrumbs(eventsCrumbs({ text: "Event buses", href: "/events/buses" }, { text: "Send events", href: "/events/send" }));
  const run = useAction();
  const bus = useSearchParams().get("bus") || DEFAULT_BUS;
  const [entries, setEntries] = useState<EventEntry[]>(() => [defaultEntry(bus)]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [sent, setSent] = useState<{ entries: EventEntry[]; result: Result } | null>(null);
  const problem = entries.map(entryError).find(Boolean) ?? null;
  const set = (i: number, e: EventEntry) => setEntries(entries.map((x, j) => (j === i ? e : x)));
  return (
    <ContentLayout header={<Header variant="h1" description="Put custom events on an event bus, to try your rules.">Send events</Header>}>
      <SpaceBetween size="l">
        <Form
          errorText={touched ? problem : undefined}
          actions={
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                setError(null);
                const done = await run(() => api<Result>("/api/events/send", { method: "POST", body: JSON.stringify({ entries }) }), (r) => (r.failed ? `${r.failed} of ${entries.length} events failed.` : `${entries.length === 1 ? "The event was" : `${entries.length} events were`} sent.`), { inlineError: true });
                setBusy(false);
                if (done.ok) setSent({ entries, result: done.value });
                else setError(done.error);
              }}
            >
              Send
            </Button>
          }
        >
          <SpaceBetween size="l">
            {entries.map((e, i) => (
              <Container
                key={i}
                header={
                  <Header variant="h2" actions={entries.length > 1 && <Button onClick={() => setEntries(entries.filter((_, j) => j !== i))}>Remove</Button>}>
                    Event entry {i + 1}
                  </Header>
                }
              >
                <SpaceBetween size="l">
                  <ColumnLayout columns={3}>
                    <FormField label="Event bus">
                      <BusSelect ariaLabel="Event bus" value={e.bus} onChange={(bus) => set(i, { ...e, bus })} />
                    </FormField>
                    <FormField label="Event source" description="Where the event comes from, such as com.example.shop.">
                      <Input value={e.source} placeholder="com.example.shop" onChange={({ detail }) => set(i, { ...e, source: detail.value })} />
                    </FormField>
                    <FormField label="Detail type" description="What happened, such as OrderPlaced.">
                      <Input value={e.detailType} placeholder="OrderPlaced" onChange={({ detail }) => set(i, { ...e, detailType: detail.value })} />
                    </FormField>
                  </ColumnLayout>
                  <FormField label="Event detail" description="A JSON object with the event's data.">
                    <CodeEditor ariaLabel="Event detail" value={e.detail} onChange={(detail) => set(i, { ...e, detail })} rows={8} />
                  </FormField>
                  <FormField label="Resources - optional" description="ARNs of the resources the event is about, one per line.">
                    <Textarea value={e.resources} rows={2} onChange={({ detail }) => set(i, { ...e, resources: detail.value })} />
                  </FormField>
                </SpaceBetween>
              </Container>
            ))}
            <Button disabled={entries.length >= MAX_ENTRIES} onClick={() => setEntries([...entries, { ...entries[entries.length - 1], detail: defaultEntry().detail }])}>
              Add another event
            </Button>
            <ActionErrorAlert error={error} />
          </SpaceBetween>
        </Form>
        {sent && (
          <Table
            header={<Header counter={`(${sent.entries.length})`}>Sent events</Header>}
            items={sent.result.entries.map((r, i) => ({ ...r, ...sent.entries[i], index: i }))}
            columnDefinitions={[
              { id: "n", header: "Entry", cell: (x) => x.index + 1 },
              { id: "bus", header: "Event bus", cell: (x) => x.bus },
              { id: "source", header: "Event source", cell: (x) => x.source },
              { id: "type", header: "Detail type", cell: (x) => x.detailType },
              { id: "result", header: "Result", cell: (x) => (x.eventId ? <StatusIndicator>Event ID {x.eventId}</StatusIndicator> : <StatusIndicator type="error">{x.errorCode}: {x.errorMessage}</StatusIndicator>) },
            ]}
          />
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}
