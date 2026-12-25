"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { eventsCrumbs, refreshEvents, ReplayStatus } from "@/components/events";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { archiveHref, busHref, busOfArn, nameOfArn, type ReplaySummary } from "@/lib/events";

export default function ReplayPage() {
  return (
    <Suspense>
      <Replay />
    </Suspense>
  );
}

const ACTIVE = ["STARTING", "RUNNING"];

function Replay() {
  const run = useAction();
  const name = useSearchParams().get("name") ?? "";
  const path = `/api/events/replay?name=${encodeURIComponent(name)}`;
  const { data: r, error } = useApi<ReplaySummary>(name ? path : null, { refreshInterval: (d?: ReplaySummary) => (d && [...ACTIVE, "CANCELLING"].includes(d.state) ? 2000 : 0) });
  const [cancelling, setCancelling] = useState(false);
  useBreadcrumbs(eventsCrumbs({ text: "Replays", href: "/events/replays" }, { text: name, href: "#" }));
  if (error) return <Alert type="error" header="Couldn't load the replay">{error.message}</Alert>;
  if (!r) return <StatusIndicator type="loading">Loading replay</StatusIndicator>;
  return (
    <SpaceBetween size="l">
      <Header variant="h1" actions={<Button disabled={!ACTIVE.includes(r.state)} onClick={() => setCancelling(true)}>Cancel</Button>}>
        {r.name}
      </Header>
      <Container header={<Header variant="h2">Replay details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Name">{r.name}</Field>
          <Field label="Status">
            <ReplayStatus state={r.state} />
          </Field>
          <Field label="Status reason">{r.stateReason || "-"}</Field>
          <Field label="Description">{r.description || "-"}</Field>
          <Field label="Source">
            <ConsoleLink href={archiveHref(nameOfArn(r.archiveArn))}>{nameOfArn(r.archiveArn)}</ConsoleLink>
          </Field>
          <Field label="Destination">{r.destination ? <ConsoleLink href={busHref(busOfArn(r.destination))}>{busOfArn(r.destination)}</ConsoleLink> : "-"}</Field>
          <Field label="Rules">{r.ruleArns.length ? r.ruleArns.map((a) => a.split("/").pop()).join(", ") : "All rules"}</Field>
          <Field label="Event start time">{formatDate(r.eventStart)}</Field>
          <Field label="Event end time">{formatDate(r.eventEnd)}</Field>
          <Field label="Replay start time">{formatDate(r.replayStart)}</Field>
          <Field label="Replay end time">{formatDate(r.replayEnd)}</Field>
          <Field label="Last replayed event time">{formatDate(r.lastReplayed)}</Field>
          <Field label="ARN">
            <Box variant="code">{r.arn}</Box>
          </Field>
        </ColumnLayout>
      </Container>
      {cancelling && (
        <ConfirmModal
          visible
          title={`Cancel replay ${r.name}?`}
          confirmLabel="Cancel replay"
          onDismiss={() => setCancelling(false)}
          onConfirm={async () => {
            const x = await run(() => api(path, { method: "DELETE" }), `Replay ${r.name} is being cancelled.`);
            setCancelling(false);
            if (x.ok) await refreshEvents();
          }}
        >
          Events already replayed stay delivered. The rest of the time frame isn&apos;t replayed.
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
