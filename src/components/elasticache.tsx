"use client";

import { useState } from "react";
import Alert from "@cloudscape-design/components/alert";
import Badge from "@cloudscape-design/components/badge";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import { mutate } from "swr";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import {
  cacheStatusIndicator,
  QUICK_RESP_COMMANDS,
  type CacheKind,
  type CommandExecutionResult,
  type ElasticacheResourceItem,
  type TagPair,
} from "@/lib/elasticache";
import { s3TagsError } from "@/lib/s3";

export function ecacheCrumbs(...extra: { text: string; href: string }[]) {
  return [{ text: "ElastiCache", href: "/elasticache" }, ...extra];
}

export function cacheHref(kind: CacheKind, id: string): string {
  return `/elasticache/caches/cache?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`;
}

export function refreshElastiCache() {
  void mutate(
    (key) => typeof key === "string" && (key.startsWith("/api/elasticache/") || key.startsWith("/api/overview")),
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

export function CacheStatusBadge({ status }: { status: string }) {
  const ind = cacheStatusIndicator(status);
  return <StatusIndicator type={ind.type}>{ind.label}</StatusIndicator>;
}

export function endpointText(ep?: { address: string; port: number }): string {
  return ep ? `${ep.address}:${ep.port}` : "-";
}

/**
 * Interactive Valkey / Redis RESP2 Command Runner connected directly to aws-emulator's
 * live Primary or Reader Replica loopback TCP socket.
 */
export function RespCommandPanel({ cache }: { cache: ElasticacheResourceItem }) {
  const run = useAction();
  const [command, setCommand] = useState("PING");
  const [target, setTarget] = useState<"primary" | "reader">("primary");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [history, setHistory] = useState<CommandExecutionResult[]>([]);

  if (cache.engine.toLowerCase() === "memcached") {
    return (
      <Alert type="info">
        The interactive RESP Command Runner supports <b>Valkey</b> and <b>Redis OSS</b> caches. Memcached clusters use
        the Memcached text/binary protocol.
      </Alert>
    );
  }

  const hasReader = Boolean(cache.readerEndpoint);
  const activeTarget: "primary" | "reader" = hasReader ? target : "primary";

  const execute = async (cmdOverride?: string) => {
    const cmdText = (cmdOverride ?? command).trim();
    if (!cmdText) return;
    setBusy(true);
    setError(null);
    const res = await run(
      () =>
        api<CommandExecutionResult>("/api/elasticache/cache", {
          method: "PATCH",
          body: JSON.stringify({
            kind: cache.kind,
            id: cache.id,
            action: "execute-command",
            command: cmdText,
            target: activeTarget,
          }),
        }),
      undefined,
      { inlineError: true },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setHistory((prev) => [res.value, ...prev].slice(0, 30));
  };

  return (
    <SpaceBetween size="m">
      <Container
        header={
          <Header
            variant="h2"
            description="Sends live RESP2 commands over TCP to this cache's local emulator socket. Switch between Primary and Reader endpoints to observe live replication."
            actions={
              history.length > 0 ? (
                <Button onClick={() => setHistory([])}>Clear history</Button>
              ) : undefined
            }
          >
            Valkey / Redis Command Runner
          </Header>
        }
      >
        <SpaceBetween size="m">
          <ColumnLayout columns={2}>
            <FormField
              label="Target endpoint"
              description={
                activeTarget === "reader"
                  ? `Reader replica: ${endpointText(cache.readerEndpoint)}`
                  : `Primary: ${endpointText(cache.primaryEndpoint)}`
              }
            >
              <SegmentedControl
                selectedId={activeTarget}
                onChange={({ detail }) => setTarget(detail.selectedId === "reader" ? "reader" : "primary")}
                options={[
                  { id: "primary", text: "Primary" },
                  { id: "reader", text: "Reader replica", disabled: !hasReader },
                ]}
              />
            </FormField>
            <FormField label="Quick commands" description="Click any verified command to run it immediately.">
              <SpaceBetween direction="horizontal" size="xxs">
                {QUICK_RESP_COMMANDS.map((q) => (
                  <Button
                    key={q.label}
                    variant="normal"
                    disabled={busy}
                    onClick={() => {
                      setCommand(q.command);
                      void execute(q.command);
                    }}
                  >
                    {q.label}
                  </Button>
                ))}
              </SpaceBetween>
            </FormField>
          </ColumnLayout>

          <FormField
            label="Command"
            description='Supports quoted arguments, e.g. SET greeting "Hello Port9297!" or GET greeting.'
          >
            <SpaceBetween direction="horizontal" size="xs">
              <div style={{ flex: 1, minWidth: 320 }}>
                <Input
                  value={command}
                  onChange={({ detail }) => setCommand(detail.value)}
                  onKeyDown={({ detail }) => {
                    if (detail.key === "Enter") void execute();
                  }}
                  placeholder='SET greeting "Hello Port9297!"'
                />
              </div>
              <Button variant="primary" loading={busy} onClick={() => void execute()}>
                Run command
              </Button>
            </SpaceBetween>
          </FormField>

          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Container>

      {history.length > 0 && (
        <Container header={<Header variant="h2" counter={`(${history.length})`}>Command transcript</Header>}>
          <SpaceBetween size="s">
            {history.map((item, idx) => (
              <Box key={`${item.endpoint}-${idx}`} padding="s" variant="div">
                <SpaceBetween size="xxs">
                  <SpaceBetween direction="horizontal" size="xs">
                    <Badge color={item.target === "reader" ? "blue" : "green"}>{item.target}</Badge>
                    <Box variant="code">
                      {item.endpoint}&gt; {item.command}
                    </Box>
                    <Box color="text-body-secondary" fontSize="body-s">
                      {item.durationMs} ms
                    </Box>
                  </SpaceBetween>
                  <Box variant="code" color={item.isError ? "text-status-error" : "inherit"}>
                    <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12 }}>{item.formatted}</pre>
                  </Box>
                </SpaceBetween>
              </Box>
            ))}
          </SpaceBetween>
        </Container>
      )}
    </SpaceBetween>
  );
}

export function ElastiCacheTagsTab({
  kind,
  id,
  tags,
  onSaved,
}: {
  kind: CacheKind;
  id: string;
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
          empty="No tags on this cache."
        />
      </Container>

      {editing && (
        <FormModal
          title="Manage cache tags"
          submitLabel="Save tags"
          size="large"
          problem={s3TagsError(draft, 50)}
          onDismiss={() => setEditing(false)}
          onSubmit={async (run) => {
            const clean = draft.filter((t) => t.key.trim());
            const res = await run(
              () =>
                api("/api/elasticache/cache", {
                  method: "PATCH",
                  body: JSON.stringify({ kind, id, action: "tags", tags: clean }),
                }),
              "Cache tags updated.",
              { inlineError: true },
            );
            if (res.ok) {
              setEditing(false);
              refreshElastiCache();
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
