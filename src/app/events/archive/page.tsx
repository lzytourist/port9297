"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { ArchiveFields, eventsCrumbs, refreshEvents } from "@/components/events";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { formatBytes, formatDate } from "@/lib/format";
import { archiveFormError, busHref, busOfArn, defaultArchiveForm, pretty, retentionLabel, type ArchiveForm, type ArchiveSummary } from "@/lib/events";

export default function ArchivePage() {
  return (
    <Suspense>
      <Archive />
    </Suspense>
  );
}

function Archive() {
  const router = useRouter();
  const run = useAction();
  const name = useSearchParams().get("name") ?? "";
  const path = `/api/events/archive?name=${encodeURIComponent(name)}`;
  const { data: a, error } = useApi<ArchiveSummary>(name ? path : null);
  const [modal, setModal] = useState<"edit" | "delete" | null>(null);
  const [form, setForm] = useState<ArchiveForm>(defaultArchiveForm());
  useBreadcrumbs(eventsCrumbs({ text: "Archives", href: "/events/archives" }, { text: name, href: "#" }));
  if (error) return <Alert type="error" header="Couldn't load the archive">{error.message}</Alert>;
  if (!a) return <StatusIndicator type="loading">Loading archive</StatusIndicator>;
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={() => setModal("delete")}>Delete</Button>
            <Button
              onClick={() => {
                setForm({
                  ...defaultArchiveForm(a.sourceArn),
                  name: a.name,
                  description: a.description,
                  retention: a.retentionDays ? "days" : "indefinite",
                  days: String(a.retentionDays || 30),
                  filter: !!a.eventPattern,
                  pattern: a.eventPattern ? pretty(a.eventPattern) : defaultArchiveForm().pattern,
                });
                setModal("edit");
              }}
            >
              Edit
            </Button>
            <Button variant="primary" onClick={() => router.push(`/events/replays/start?archive=${encodeURIComponent(a.name)}`)}>
              Replay
            </Button>
          </SpaceBetween>
        }
      >
        {a.name}
      </Header>
      <Container header={<Header variant="h2">Archive details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Name">{a.name}</Field>
          <Field label="Status">{a.state}</Field>
          <Field label="Source">
            <ConsoleLink href={busHref(busOfArn(a.sourceArn))}>{busOfArn(a.sourceArn)}</ConsoleLink>
          </Field>
          <Field label="Description">{a.description || "-"}</Field>
          <Field label="Retention period">{retentionLabel(a.retentionDays)}</Field>
          <Field label="Creation time">{formatDate(a.createdAt)}</Field>
          <Field label="Event count">{a.eventCount}</Field>
          <Field label="Size">{formatBytes(a.sizeBytes)}</Field>
          <Field label="ARN">
            <Box variant="code">{a.arn}</Box>
          </Field>
        </ColumnLayout>
      </Container>
      <Container header={<Header variant="h2">Event pattern</Header>}>{a.eventPattern ? <CodeBlock label="Event pattern" code={pretty(a.eventPattern)} /> : <Box color="text-body-secondary">No pattern: the archive keeps every event on the bus.</Box>}</Container>
      {modal === "edit" && (
        <FormModal
          title={`Edit archive ${a.name}`}
          submitLabel="Update"
          size="large"
          problem={archiveFormError(form, false)}
          onDismiss={() => setModal(null)}
          onSubmit={async (r) => {
            const x = await r(() => api(path, { method: "PUT", body: JSON.stringify({ form }) }), `Archive ${a.name} was updated.`, { inlineError: true });
            if (x.ok) {
              setModal(null);
              await refreshEvents();
            }
            return x;
          }}
        >
          <ArchiveFields f={form} set={setForm} creating={false} />
        </FormModal>
      )}
      {modal === "delete" && (
        <ConfirmModal
          visible
          title={`Delete archive ${a.name}?`}
          confirmLabel="Delete"
          confirmPhrase="delete"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const x = await run(() => api(path, { method: "DELETE" }), `Archive ${a.name} was deleted.`, { successPath: "/events/archives" });
            if (x.ok) {
              await refreshEvents();
              router.push("/events/archives");
            }
          }}
        >
          The archived events are deleted, and you can&apos;t replay them. To confirm, type <b>delete</b>.
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
