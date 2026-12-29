"use client";

import { useState } from "react";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import { mutate } from "swr";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { userStatusIndicator, type TagPair } from "@/lib/cognito";
import { s3TagsError } from "@/lib/s3";

export function cognitoCrumbs(...extra: { text: string; href: string }[]) {
  return [{ text: "Cognito", href: "/cognito" }, ...extra];
}

export const userPoolHref = (id: string) => `/cognito/user-pools/pool?id=${encodeURIComponent(id)}`;
export const identityPoolHref = (id: string) => `/cognito/identity-pools/pool?id=${encodeURIComponent(id)}`;

export function refreshCognito() {
  void mutate((key) => typeof key === "string" && (key.startsWith("/api/cognito/") || key.startsWith("/api/overview")));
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

export function UserStatus({ status, enabled }: { status: string; enabled: boolean }) {
  const s = userStatusIndicator(status, enabled);
  return <StatusIndicator type={s.type}>{s.label}</StatusIndicator>;
}

/** Decoded JWT claims in a table, with the raw token below. */
export function TokenView({ title, token, claims }: { title: string; token: string; claims?: Record<string, unknown> }) {
  const rows = Object.entries(claims ?? {}).map(([name, value]) => ({
    name,
    value: typeof value === "string" ? value : JSON.stringify(value),
  }));
  return (
    <Container header={<Header variant="h3">{title}</Header>}>
      <SpaceBetween size="s">
        <Table
          variant="embedded"
          items={rows}
          columnDefinitions={[
            { id: "name", header: "Claim", cell: (r) => <b>{r.name}</b> },
            { id: "value", header: "Value", cell: (r) => r.value },
          ]}
          empty="No claims"
        />
        <Box variant="code">
          <div style={{ wordBreak: "break-all", fontSize: 11, maxHeight: 90, overflow: "auto" }}>{token}</div>
        </Box>
        {copyable(token, `${title} token`)}
      </SpaceBetween>
    </Container>
  );
}

export function CognitoTagsTab(props: {
  endpoint: "/api/cognito/user-pool" | "/api/cognito/identity-pool";
  id: string;
  tags: TagPair[];
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<TagPair[]>(props.tags);
  return (
    <>
      <Container
        header={
          <Header
            variant="h2"
            counter={`(${props.tags.length})`}
            actions={
              <Button
                onClick={() => {
                  setDraft(props.tags.map((t) => ({ ...t })));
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
          items={props.tags}
          columnDefinitions={[
            { id: "key", header: "Key", cell: (t) => t.key },
            { id: "value", header: "Value", cell: (t) => t.value || "-" },
          ]}
          empty="No tags."
        />
      </Container>
      {editing && (
        <FormModal
          title="Manage tags"
          submitLabel="Save"
          size="large"
          problem={s3TagsError(draft, 50)}
          onDismiss={() => setEditing(false)}
          onSubmit={async (run) => {
            const res = await run(
              () =>
                api(props.endpoint, {
                  method: "PATCH",
                  body: JSON.stringify({ id: props.id, kind: "tags", tags: draft.filter((t) => t.key.trim()) }),
                }),
              "Tags updated.",
              { inlineError: true },
            );
            if (res.ok) {
              setEditing(false);
              props.onSaved();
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
