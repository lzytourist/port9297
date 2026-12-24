"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { useInstance } from "@/components/InstanceProvider";
import { LogEventsTable, type LogEventRow } from "@/components/logs";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { groupHref, streamHref } from "@/lib/logs";

interface Page {
  events: LogEventRow[];
  forwardToken?: string;
  backwardToken?: string;
}

function StreamEvents() {
  const params = useSearchParams();
  const group = params.get("group") ?? "";
  const stream = params.get("stream") ?? "";
  const { port, region } = useInstance();
  const run = useAction();
  useBreadcrumbs([
    { text: "CloudWatch Logs", href: "/logs/groups" },
    { text: "Log groups", href: "/logs/groups" },
    { text: group, href: groupHref(group) },
    { text: stream, href: streamHref(group, stream) },
  ]);
  const [events, setEvents] = useState<LogEventRow[] | null>(null);
  const [older, setOlder] = useState<string | undefined>();
  const [newer, setNewer] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("");

  const base = `/api/logs/events?group=${encodeURIComponent(group)}&stream=${encodeURIComponent(stream)}`;
  const fetchPage = useCallback(
    (token?: string) => api<Page>(token ? `${base}&token=${encodeURIComponent(token)}` : base),
    [base],
  );

  // Load the newest events when the page opens or the emulator changes.
  useEffect(() => {
    if (!port || !group || !stream) return;
    let cancelled = false;
    fetchPage().then(
      (page) => {
        if (cancelled) return;
        setEvents(page.events);
        setOlder(page.events.length ? page.backwardToken : undefined);
        setNewer(page.forwardToken);
      },
      () => !cancelled && setEvents([]),
    );
    return () => {
      cancelled = true;
    };
  }, [fetchPage, port, region, group, stream]);

  async function loadOlder() {
    setBusy(true);
    const done = await run(() => fetchPage(older));
    setBusy(false);
    if (!done.ok) return;
    setEvents((e) => [...done.value.events, ...(e ?? [])]);
    // The backward token stays the same once there's nothing older.
    setOlder(done.value.events.length && done.value.backwardToken !== older ? done.value.backwardToken : undefined);
  }

  async function loadNewer() {
    setBusy(true);
    const done = await run(() => fetchPage(newer));
    setBusy(false);
    if (!done.ok) return;
    setEvents((e) => [...(e ?? []), ...done.value.events]);
    setNewer(done.value.forwardToken);
  }

  if (!group || !stream) return <StatusIndicator type="error">No log stream given.</StatusIndicator>;
  const shown = (events ?? []).filter((e) => e.message.toLowerCase().includes(filter.toLowerCase()));

  return (
    <SpaceBetween size="l">
      <Header variant="h1" description={`Log group: ${group}`}>
        {stream}
      </Header>
      <LogEventsTable
        loading={events === null}
        events={shown}
        header={
          <Header
            counter={events ? `(${shown.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Input type="search" value={filter} placeholder="Filter events" onChange={({ detail }) => setFilter(detail.value)} />
                <Button disabled={!older} loading={busy} onClick={loadOlder}>
                  Load older events
                </Button>
                <Button iconName="refresh" disabled={!newer} loading={busy} onClick={loadNewer}>
                  Load newer events
                </Button>
              </SpaceBetween>
            }
          >
            Log events
          </Header>
        }
        empty={events?.length ? "No events match the filter." : "No events in this stream."}
      />
      <Box variant="small" color="text-body-secondary">
        Opens on the latest 100 events. Use Load older events to see earlier ones.
      </Box>
    </SpaceBetween>
  );
}

export default function LogStreamPage() {
  return (
    <Suspense fallback={<StatusIndicator type="loading">Loading log events</StatusIndicator>}>
      <StreamEvents />
    </Suspense>
  );
}
