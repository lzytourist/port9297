"use client";

import { useState } from "react";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import Header from "@cloudscape-design/components/header";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import { mutate } from "swr";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { acmStatusIndicator, type TagPair } from "@/lib/acm";
import { api } from "@/lib/api";
import { s3TagsError } from "@/lib/s3";

export function acmCrumbs(...extra: { text: string; href: string }[]) {
  return [{ text: "Certificate Manager", href: "/acm" }, ...extra];
}

export function certHref(arn: string): string {
  return `/acm/certificate?arn=${encodeURIComponent(arn)}`;
}

export function refreshAcm() {
  void mutate((key) => typeof key === "string" && (key.startsWith("/api/acm/") || key.startsWith("/api/overview")));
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

export function AcmStatusBadge({ status }: { status: string }) {
  const ind = acmStatusIndicator(status);
  return <StatusIndicator type={ind.type}>{ind.label}</StatusIndicator>;
}

export function AcmTagsTab({
  arn,
  tags,
  onSaved,
}: {
  arn: string;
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
            { id: "value", header: "Value", cell: (t) => t.value },
          ]}
          empty="No tags on this certificate."
        />
      </Container>

      {editing && (
        <FormModal
          title="Manage certificate tags"
          submitLabel="Save tags"
          size="large"
          problem={s3TagsError(draft, 50)}
          onDismiss={() => setEditing(false)}
          onSubmit={async (run) => {
            const clean = draft.filter((t) => t.key.trim());
            const res = await run(
              () =>
                api("/api/acm/certificate", {
                  method: "PATCH",
                  body: JSON.stringify({ arn, kind: "tags", tags: clean }),
                }),
              "Certificate tags updated.",
              { inlineError: true },
            );
            if (res.ok) {
              setEditing(false);
              refreshAcm();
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
