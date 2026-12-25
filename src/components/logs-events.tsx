"use client";

import { useCallback, useEffect, useState } from "react";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Select from "@cloudscape-design/components/select";
import Table from "@cloudscape-design/components/table";
import Textarea from "@cloudscape-design/components/textarea";
import { useApi, useInstance } from "@/components/InstanceProvider";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Toggle from "@cloudscape-design/components/toggle";
import { LogEventsTable, rangeTimes, TimeRangePicker, type TimeRange } from "@/components/logs";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import type { LogEvent, LogStreamSummary } from "@/lib/logs";

interface Page {
  events: LogEvent[];
  nextToken?: string;
  backwardToken?: string;
  forwardToken?: string;
}

/**
 * The log events view: "Filter events" pattern, a time range, Display (plain text), Temporary
 * unmask, and paging. With `stream`, one stream (newest first, "Load older events"); without,
 * every stream of the group ("Search log group").
 */
export function EventsView({ group, stream, masked }: { group: string; stream?: string; masked: boolean }) {
  const run = useAction();
  const { port, region } = useInstance();
  const [pattern, setPattern] = useState("");
  const [range, setRange] = useState<TimeRange>(null);
  const [plain, setPlain] = useState(false);
  const [unmask, setUnmask] = useState(false);
  const [events, setEvents] = useState<LogEvent[]>([]);
  const [token, setToken] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [request, setRequest] = useState({ pattern: "", range: null as TimeRange, unmask: false, n: 0 });

  const load = useCallback(
    async (req: typeof request, from?: string) => {
      setBusy(true);
      const times = rangeTimes(req.range, Date.now());
      const q = new URLSearchParams({ group });
      if (stream) q.set("stream", stream);
      if (req.pattern) q.set("pattern", req.pattern);
      if (times.start) q.set("start", String(times.start));
      if (times.end) q.set("end", String(times.end));
      if (req.unmask) q.set("unmask", "1");
      if (from) q.set("token", from);
      const done = await run(() => api<Page>(`/api/logs/events?${q}`), undefined, { inlineError: true });
      setBusy(false);
      if (!done.ok) {
        setError(done.error);
        return;
      }
      setError(null);
      const page = done.value;
      const byStream = Boolean(stream && !req.pattern);
      // A stream reads backward from the newest events; a search reads forward.
      const next = byStream ? (page.events.length ? page.backwardToken : undefined) : page.nextToken;
      setEvents((old) => (from ? (byStream ? [...page.events, ...old] : [...old, ...page.events]) : page.events));
      setToken(next);
    },
    [group, stream, run],
  );

  // Loads once the emulator is known, and again when the filters, emulator or Region change.
  useEffect(() => {
    if (!port) return;
    const id = setTimeout(() => void load(request));
    return () => clearTimeout(id);
  }, [request, load, port, region]);

  const apply = (changes: Partial<typeof request>) => setRequest((r) => ({ ...r, pattern, range, unmask, ...changes, n: r.n + 1 }));

  return (
    <SpaceBetween size="l">
      <EventsFilterBar
        pattern={pattern}
        onPattern={setPattern}
        range={range}
        onRange={(r) => {
          setRange(r);
          apply({ range: r });
        }}
        onApply={() => apply({})}
      />
      <LogEventsTable
        events={events}
        group={stream ? undefined : group}
        loading={busy && !events.length}
        plain={plain}
        header={
          <Header
            counter={`(${events.length}${token ? "+" : ""})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                {masked && (
                  <Toggle
                    checked={unmask}
                    onChange={({ detail }) => {
                      setUnmask(detail.checked);
                      apply({ unmask: detail.checked });
                    }}
                  >
                    Temporary unmask
                  </Toggle>
                )}
                <ButtonDropdown items={[{ id: "plain", text: plain ? "View as table" : "View in plain text" }]} onItemClick={() => setPlain(!plain)}>
                  Display
                </ButtonDropdown>
                <Button iconName="refresh" ariaLabel="Refresh events" loading={busy} onClick={() => apply({})} />
              </SpaceBetween>
            }
          >
            Log events
          </Header>
        }
        empty={pattern ? "No events match the filter pattern." : "No events in this time range."}
        footer={
          token ? (
            <Box textAlign="center">
              <Button loading={busy} onClick={() => load(request, token)}>
                {stream && !request.pattern ? "Load older events" : "Load more"}
              </Button>
            </Box>
          ) : undefined
        }
      />
      <ActionErrorAlert error={error} />
    </SpaceBetween>
  );
}

/** The filter bar: "Filter events" and the time range, applied with Enter or the range picker. */
export function EventsFilterBar(props: { pattern: string; onPattern: (p: string) => void; range: TimeRange; onRange: (r: TimeRange) => void; onApply: () => void }) {
  return (
    <SpaceBetween direction="horizontal" size="xs">
      <div style={{ minWidth: 420 }}>
        <Input
          type="search"
          value={props.pattern}
          placeholder="Filter events - press enter to search"
          ariaLabel="Filter events"
          onChange={({ detail }) => props.onPattern(detail.value)}
          onKeyDown={({ detail }) => detail.key === "Enter" && props.onApply()}
        />
      </div>
      <TimeRangePicker value={props.range} onChange={props.onRange} />
    </SpaceBetween>
  );
}

/** "Test pattern": runs a filter pattern over events from a stream, or typed-in sample events. */
export function TestPattern({ group, pattern }: { group: string; pattern: string }) {
  const run = useAction();
  const { data: streams } = useApi<{ streams: LogStreamSummary[] }>(`/api/logs/streams?group=${encodeURIComponent(group)}`);
  const [stream, setStream] = useState("");
  const [sample, setSample] = useState("");
  const [result, setResult] = useState<{ eventNumber: number; message: string; extracted: Record<string, string> }[] | null>(null);
  const lines = sample.split("\n").filter(Boolean);
  const columns = [...new Set((result ?? []).flatMap((m) => Object.keys(m.extracted)))];
  return (
    <Container header={<Header variant="h2" description="Try the pattern on log events before you create the filter.">Test pattern</Header>}>
      <SpaceBetween size="m">
        <FormField label="Select log data to test">
          <Select
            placeholder="Custom log data"
            selectedOption={stream ? { value: stream, label: stream } : { value: "", label: "Custom log data" }}
            options={[{ value: "", label: "Custom log data" }, ...(streams?.streams ?? []).map((s) => ({ value: s.name, label: s.name }))]}
            onChange={async ({ detail }) => {
              const s = detail.selectedOption.value ?? "";
              setStream(s);
              if (!s) return;
              const done = await run(() => api<{ events: LogEvent[] }>(`/api/logs/events?${new URLSearchParams({ group, stream: s })}`));
              if (done.ok) setSample(done.value.events.slice(-50).map((e) => e.message.trimEnd()).join("\n"));
            }}
          />
        </FormField>
        <FormField label="Log event messages" description="One log event per line, up to 50.">
          <Textarea rows={8} value={sample} onChange={({ detail }) => setSample(detail.value)} placeholder="ERROR Something failed" />
        </FormField>
        <Button
          disabled={!lines.length}
          onClick={async () => {
            const done = await run(() => api<{ matches: typeof result }>("/api/logs/metric-filters", { method: "POST", body: JSON.stringify({ test: { pattern, messages: lines.slice(0, 50) } }) }));
            if (done.ok) setResult(done.value.matches);
          }}
        >
          Test pattern
        </Button>
        {result && (
          <Table
            header={<Header variant="h3">Results: found {result.length} matches out of {Math.min(lines.length, 50)} event(s) in the sample log.</Header>}
            items={result}
            columnDefinitions={[
              { id: "n", header: "Line", width: 80, cell: (m) => m.eventNumber },
              { id: "message", header: "Message", cell: (m) => <code>{m.message}</code> },
              ...columns.map((c) => ({ id: c, header: c, cell: (m: { extracted: Record<string, string> }) => m.extracted[c] ?? "-" })),
            ]}
            empty={<Box textAlign="center">No matches</Box>}
          />
        )}
      </SpaceBetween>
    </Container>
  );
}
