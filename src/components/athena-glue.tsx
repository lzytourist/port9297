"use client";

import { useState } from "react";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import { mutate } from "swr";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import {
  athenaQueryStateIndicator,
  glueStateIndicator,
  type TagPair,
} from "@/lib/athena-glue";
import { s3TagsError } from "@/lib/s3";

export function athenaCrumbs(...extra: { text: string; href: string }[]) {
  return [{ text: "Amazon Athena", href: "/athena" }, ...extra];
}

export function glueCrumbs(...extra: { text: string; href: string }[]) {
  return [{ text: "AWS Glue", href: "/glue" }, ...extra];
}

export function glueTableHref(database: string, table: string): string {
  return `/glue/tables/table?database=${encodeURIComponent(database)}&name=${encodeURIComponent(table)}`;
}

export function athenaEditorHref(opts: { database?: string; table?: string; query?: string; workGroup?: string }): string {
  const params = new URLSearchParams();
  if (opts.database) params.set("database", opts.database);
  if (opts.table) params.set("table", opts.table);
  if (opts.query) params.set("query", opts.query);
  if (opts.workGroup) params.set("workGroup", opts.workGroup);
  const qs = params.toString();
  return qs ? `/athena?${qs}` : "/athena";
}

export function refreshAthenaGlue() {
  void mutate((key) => {
    const p = Array.isArray(key) ? key[0] : key;
    return (
      typeof p === "string" &&
      (p.startsWith("/api/athena/") || p.startsWith("/api/glue/") || p.startsWith("/api/overview"))
    );
  });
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

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AthenaStateBadge({ state }: { state: string }) {
  const ind = athenaQueryStateIndicator(state);
  return <StatusIndicator type={ind.type}>{ind.label}</StatusIndicator>;
}

export function GlueStateBadge({ state }: { state: string }) {
  const ind = glueStateIndicator(state);
  return <StatusIndicator type={ind.type}>{ind.label}</StatusIndicator>;
}

export function GlueTableTagsTab({
  databaseName,
  tableName,
  tags,
  onSaved,
}: {
  databaseName: string;
  tableName: string;
  tags: TagPair[];
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<TagPair[]>([]);

  const openEdit = () => {
    setDraft(tags.map((t) => ({ ...t })));
    setEditing(true);
  };

  return (
    <SpaceBetween size="m">
      <Table
        variant="embedded"
        items={tags}
        empty={
          <Box textAlign="center" color="inherit" padding="m">
            <b>No tags</b>
            <Box variant="p" color="text-body-secondary">
              Add key-value tags to this Glue Data Catalog table.
            </Box>
          </Box>
        }
        header={
          <Header
            variant="h3"
            counter={`(${tags.length})`}
            actions={<Button onClick={openEdit}>Manage tags</Button>}
          >
            Tags
          </Header>
        }
        columnDefinitions={[
          { id: "key", header: "Key", cell: (t) => t.key },
          { id: "value", header: "Value", cell: (t) => t.value || "-" },
        ]}
      />

      {editing && (
        <FormModal
          title="Manage tags"
          submitLabel="Save tags"
          size="large"
          problem={s3TagsError(draft, 50)}
          onDismiss={() => setEditing(false)}
          onSubmit={async (run) => {
            const res = await run(
              () =>
                api("/api/glue/tables", {
                  method: "PATCH",
                  body: JSON.stringify({ databaseName, tableName, kind: "tags", tags: draft }),
                }),
              `Updated tags for ${databaseName}.${tableName}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setEditing(false);
              refreshAthenaGlue();
              onSaved();
            }
            return res;
          }}
        >
          <S3TagsEditor tags={draft} onChange={setDraft} max={50} />
        </FormModal>
      )}
    </SpaceBetween>
  );
}
