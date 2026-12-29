"use client";

import { useState } from "react";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import Header from "@cloudscape-design/components/header";
import Modal from "@cloudscape-design/components/modal";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import { mutate } from "swr";
import { ConsoleLink } from "@/components/ConsoleLink";
import { Field, S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import type { CloudTrailEventItem, TagPair } from "@/lib/cloudtrail";
import { formatDate } from "@/lib/format";
import { s3TagsError } from "@/lib/s3";

export function ctCrumbs(...extra: { text: string; href: string }[]) {
  return [{ text: "CloudTrail", href: "/cloudtrail" }, ...extra];
}

export function trailHref(name: string): string {
  return `/cloudtrail/trails/trail?name=${encodeURIComponent(name)}`;
}

export function refreshCloudTrail() {
  void mutate(
    (key) => typeof key === "string" && (key.startsWith("/api/cloudtrail/") || key.startsWith("/api/overview")),
  );
}

export function copyable(value: string, label: string) {
  return (
    <CopyToClipboard
      variant="inline"
      textToCopy={value}
      copyButtonAriaLabel={`Copy ${label}`}
      copySuccessText={`${label} copied`}
      copyErrorText={`Failed to copy ${label}`}
    />
  );
}

export function EventDetailModal({
  event,
  onDismiss,
}: {
  event: CloudTrailEventItem | null;
  onDismiss: () => void;
}) {
  if (!event) return null;
  const formattedJson = event.parsedEvent
    ? JSON.stringify(event.parsedEvent, null, 2)
    : event.rawEvent || "{}";

  return (
    <Modal
      visible
      size="large"
      onDismiss={onDismiss}
      header={`Event record: ${event.eventName}`}
      footer={
        <Box float="right">
          <Button variant="primary" onClick={onDismiss}>
            Close
          </Button>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Event ID">{copyable(event.eventId, "Event ID")}</Field>
          <Field label="Event source">{event.eventSource}</Field>
          <Field label="Event time">{event.eventTime ? formatDate(event.eventTime) : "-"}</Field>
          <Field label="User name">{event.username}</Field>
          <Field label="Access key ID">{event.accessKeyId || "-"}</Field>
          <Field label="Read-only">{event.readOnly ? "true" : "false"}</Field>
        </ColumnLayout>

        {event.resources.length > 0 && (
          <Table
            variant="embedded"
            items={event.resources}
            columnDefinitions={[
              { id: "type", header: "Resource type", cell: (r) => r.resourceType || "-" },
              {
                id: "name",
                header: "Resource name",
                cell: (r) =>
                  r.consoleHref ? (
                    <ConsoleLink href={r.consoleHref}>{r.resourceName || "-"}</ConsoleLink>
                  ) : (
                    r.resourceName || "-"
                  ),
              },
            ]}
          />
        )}

        <Container header={<Header variant="h3">Event record JSON</Header>}>
          <Box variant="code">
            <pre style={{ margin: 0, maxHeight: 360, overflow: "auto", whiteSpace: "pre-wrap", fontSize: 12 }}>
              {formattedJson}
            </pre>
          </Box>
        </Container>
      </SpaceBetween>
    </Modal>
  );
}

export function CloudTrailTagsTab({
  trailName,
  tags,
  onSaved,
}: {
  trailName: string;
  tags: TagPair[];
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<TagPair[]>(tags);

  return (
    <>
      <Container
        header={
          <Header
            variant="h2"
            counter={`(${tags.length})`}
            actions={
              <Button
                onClick={() => {
                  setDraft(tags.map((t) => ({ ...t })));
                  setEditing(true);
                }}
              >
                Manage tags
              </Button>
            }
          >
            Tags
          </Header>
        }
      >
        <Table
          variant="embedded"
          items={tags}
          columnDefinitions={[
            { id: "key", header: "Key", cell: (t) => t.key },
            { id: "value", header: "Value", cell: (t) => t.value || "-" },
          ]}
          empty="No tags on this trail."
        />
      </Container>

      {editing && (
        <FormModal
          title="Manage trail tags"
          submitLabel="Save tags"
          size="large"
          problem={s3TagsError(draft, 50)}
          onDismiss={() => setEditing(false)}
          onSubmit={async (run) => {
            const clean = draft.filter((t) => t.key.trim());
            const res = await run(
              () =>
                api("/api/cloudtrail/trail", {
                  method: "PATCH",
                  body: JSON.stringify({ name: trailName, kind: "tags", tags: clean }),
                }),
              "Trail tags updated.",
              { inlineError: true },
            );
            if (res.ok) {
              setEditing(false);
              refreshCloudTrail();
              onSaved();
            }
            return res;
          }}
        >
          <S3TagsEditor tags={draft} onChange={setDraft} max={50} />
        </FormModal>
      )}
    </>
  );
}
