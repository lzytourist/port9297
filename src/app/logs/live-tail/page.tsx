"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import TokenGroup from "@cloudscape-design/components/token-group";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { ApiRequestError, apiStream } from "@/lib/api";
import { streamHref, type LogGroupSummary, type LogStreamSummary } from "@/lib/logs";

interface TailEvent {
  id: number;
  group: string;
  stream?: string;
  timestamp: string;
  message: string;
}

/** The most events kept on the page; older ones scroll away, as in the console. */
const MAX_EVENTS = 1000;

export default function LiveTailPage() {
  return (
    <Suspense>
      <LiveTail />
    </Suspense>
  );
}

function Highlighted({ text, terms }: { text: string; terms: string[] }) {
  const active = terms.filter(Boolean);
  if (!active.length) return <>{text}</>;
  const re = new RegExp(`(${active.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return (
    <>
      {text.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}
    </>
  );
}

function LiveTail() {
  useBreadcrumbs([
    { text: "CloudWatch", href: "/logs/groups" },
    { text: "Live Tail", href: "/logs/live-tail" },
  ]);
  const params = useSearchParams();
  const groupsList = useApi<{ groups: LogGroupSummary[] }>("/api/logs/groups");
  const [groups, setGroups] = useState<string[]>(() => params.getAll("group").slice(0, 10));
  const [streams, setStreams] = useState<string[]>([]);
  const streamsList = useApi<{ streams: LogStreamSummary[] }>(groups.length === 1 ? `/api/logs/streams?group=${encodeURIComponent(groups[0])}` : null);
  const [pattern, setPattern] = useState("");
  const [termInput, setTermInput] = useState("");
  const [terms, setTerms] = useState<string[]>([]);
  const [events, setEvents] = useState<TailEvent[]>([]);
  const [running, setRunning] = useState(false);
  const [sampled, setSampled] = useState(false);
  const [rate, setRate] = useState(0);
  const [error, setError] = useState<ActionError | null>(null);
  const [applied, setApplied] = useState<{ groups: string[]; streams: string[]; pattern: string } | null>(null);
  const controller = useRef<AbortController | null>(null);
  const nextId = useRef(0);

  useEffect(() => () => controller.current?.abort(), []);

  const stop = () => {
    controller.current?.abort();
    controller.current = null;
    setRunning(false);
    setRate(0);
  };

  const start = async (filters = { groups, streams: groups.length === 1 ? streams : [], pattern }) => {
    controller.current?.abort();
    if (!filters.groups.length) {
      setError({ title: "Select log groups", message: "Select at least one log group to tail.", notImplemented: false });
      return;
    }
    const abort = new AbortController();
    controller.current = abort;
    setError(null);
    setApplied(filters);
    setRunning(true);
    setSampled(false);
    const q = new URLSearchParams(filters.groups.map((g) => ["group", g]));
    for (const s of filters.streams) q.append("stream", s);
    if (filters.pattern) q.set("pattern", filters.pattern);
    const window: { at: number; n: number }[] = [];
    try {
      const reader = await apiStream(`/api/logs/live-tail?${q}`, abort.signal);
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const update = JSON.parse(line) as { results: Omit<TailEvent, "id">[]; sampled: boolean; error?: { code: string; message: string } };
          if (update.error) {
            setError({ title: update.error.code, message: update.error.message, notImplemented: false });
            continue;
          }
          const now = Date.now();
          window.push({ at: now, n: update.results.length });
          while (window.length && window[0].at < now - 30_000) window.shift();
          setRate(window.reduce((sum, w) => sum + w.n, 0) / 30);
          if (update.sampled) setSampled(true);
          if (update.results.length) {
            const fresh = update.results.map((r) => ({ ...r, id: nextId.current++ }));
            setEvents((old) => [...old, ...fresh].slice(-MAX_EVENTS));
          }
        }
      }
      if (controller.current === abort) setError((e) => e ?? { title: "The session ended", message: "Live Tail sessions end after 30 minutes, or when the emulator stops. Choose Start to tail again.", notImplemented: false });
    } catch (e) {
      if (abort.signal.aborted) return;
      setError(e instanceof ApiRequestError ? { title: e.code, message: e.message, notImplemented: e.notImplemented } : { title: "Live Tail stopped", message: String(e), notImplemented: false });
    } finally {
      if (controller.current === abort) {
        controller.current = null;
        setRunning(false);
        setRate(0);
      }
    }
  };

  const addTerm = () => {
    const t = termInput.trim();
    if (t && !terms.includes(t) && terms.length < 5) setTerms([...terms, t]);
    setTermInput("");
  };

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description="Watch new log events as they arrive in up to 10 log groups."
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={() => setEvents([])} disabled={!events.length}>
              Clear
            </Button>
            {running ? (
              <Button onClick={stop}>Stop</Button>
            ) : (
              <Button variant="primary" onClick={() => start()}>
                Start
              </Button>
            )}
          </SpaceBetween>
        }
      >
        Live Tail
      </Header>
      <Grid gridDefinition={[{ colspan: { default: 12, l: 4 } }, { colspan: { default: 12, l: 8 } }]}>
        <Container header={<Header variant="h2">Filter</Header>}>
          <SpaceBetween size="l">
            <FormField label="Select log groups" description="Up to 10.">
              <Multiselect
                statusType={groupsList.isLoading ? "loading" : "finished"}
                selectedOptions={groups.map((g) => ({ value: g, label: g }))}
                options={(groupsList.data?.groups ?? []).map((g) => ({ value: g.name, label: g.name, disabled: groups.length >= 10 && !groups.includes(g.name) }))}
                filteringType="auto"
                placeholder="Select log groups"
                tokenLimit={3}
                empty="No log groups"
                onChange={({ detail }) => {
                  setGroups(detail.selectedOptions.map((o) => o.value!).slice(0, 10));
                  setStreams([]);
                }}
              />
            </FormField>
            <FormField label={<>Select log streams - <i>optional</i></>} description={groups.length === 1 ? "Tail only these log streams." : "Available when one log group is selected."}>
              <Multiselect
                disabled={groups.length !== 1}
                statusType={streamsList.isLoading ? "loading" : "finished"}
                selectedOptions={streams.map((s) => ({ value: s, label: s }))}
                options={(streamsList.data?.streams ?? []).map((s) => ({ value: s.name, label: s.name }))}
                filteringType="auto"
                placeholder="All log streams"
                empty="No log streams"
                onChange={({ detail }) => setStreams(detail.selectedOptions.map((o) => o.value!).slice(0, 100))}
              />
            </FormField>
            <FormField label={<>Add filter patterns - <i>optional</i></>} description="Only matching events are shown.">
              <Input value={pattern} placeholder='For example: ERROR or { $.level = "error" }' onChange={({ detail }) => setPattern(detail.value)} />
            </FormField>
            <FormField label={<>Highlight terms - <i>optional</i></>} description="Up to 5 terms, highlighted in the events shown.">
              <SpaceBetween size="xs">
                <Grid gridDefinition={[{ colspan: 9 }, { colspan: 3 }]}>
                  <Input value={termInput} placeholder="Enter a term" onChange={({ detail }) => setTermInput(detail.value)} onKeyDown={({ detail }) => detail.key === "Enter" && addTerm()} />
                  <Button disabled={!termInput.trim() || terms.length >= 5} onClick={addTerm}>
                    Add
                  </Button>
                </Grid>
                <TokenGroup items={terms.map((t) => ({ label: t, dismissLabel: `Remove ${t}` }))} onDismiss={({ detail }) => setTerms(terms.filter((_, i) => i !== detail.itemIndex))} />
              </SpaceBetween>
            </FormField>
            <Button onClick={() => start()}>Apply filters</Button>
          </SpaceBetween>
        </Container>
        <SpaceBetween size="m">
          <ActionErrorAlert error={error} />
          <Alert type="info" header="Events arrive in batches here">
            AWS Emulator returns about 10 seconds of a Live Tail session at a time, so new events show up in batches roughly every 10 seconds, instead of within a second or two as in AWS.
          </Alert>
          {sampled && <Alert type="info">Events are arriving faster than Live Tail can show them, so some are sampled out. Add a filter pattern to see fewer, more relevant events.</Alert>}
          <Container
            header={
              <Header
                variant="h2"
                counter={`(${events.length})`}
                description={applied ? `${applied.groups.join(", ")}${applied.streams.length ? ` · ${applied.streams.length} log stream(s)` : ""}${applied.pattern ? ` · filter: ${applied.pattern}` : ""}` : "Choose log groups and Start."}
                info={running ? <StatusIndicator type="in-progress">Streaming · {rate.toFixed(1)} events/sec · {sampled ? "sampled" : "100% displayed"}</StatusIndicator> : <StatusIndicator type="stopped">Stopped</StatusIndicator>}
              >
                Log events
              </Header>
            }
          >
            {!events.length ? (
              <Box textAlign="center" color="text-body-secondary" padding="l">
                {running ? "Waiting for new log events…" : "No events yet. Live Tail shows events that arrive after you start."}
              </Box>
            ) : (
              <div className="live-tail">
                {[...events].reverse().map((e) => (
                  <div key={e.id} className="live-tail-event">
                    <Box variant="small" color="text-body-secondary">
                      {new Date(e.timestamp).toLocaleString()} · {applied && applied.groups.length > 1 ? `${e.group} · ` : ""}
                      {e.stream ? <ConsoleLink href={streamHref(e.group, e.stream)}>{e.stream}</ConsoleLink> : null}
                    </Box>
                    <div className="log-message">
                      <Highlighted text={e.message} terms={terms} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Container>
        </SpaceBetween>
      </Grid>
    </SpaceBetween>
  );
}
