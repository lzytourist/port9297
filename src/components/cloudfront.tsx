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
import Modal from "@cloudscape-design/components/modal";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import { mutate } from "swr";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { cfStatusIndicator, type EdgeTestResult, type TagPair } from "@/lib/cloudfront";
import { s3TagsError } from "@/lib/s3";

export function cfCrumbs(...extra: { text: string; href: string }[]) {
  return [{ text: "CloudFront", href: "/cloudfront" }, ...extra];
}

export function distHref(id: string): string {
  return `/cloudfront/distributions/distribution?id=${encodeURIComponent(id)}`;
}

export function fnHref(name: string): string {
  return `/cloudfront/functions/function?name=${encodeURIComponent(name)}`;
}

export function refreshCloudFront() {
  void mutate(
    (key) => typeof key === "string" && (key.startsWith("/api/cloudfront/") || key.startsWith("/api/overview")),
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

export function CfStatusBadge({ status, enabled = true }: { status: string; enabled?: boolean }) {
  const ind = cfStatusIndicator(status, enabled);
  return <StatusIndicator type={ind.type}>{ind.label}</StatusIndicator>;
}

export function EdgeTestModal({
  visible,
  distributionId,
  domainName,
  defaultHost,
  onDismiss,
}: {
  visible: boolean;
  distributionId: string;
  domainName: string;
  defaultHost?: string;
  onDismiss: () => void;
}) {
  const run = useAction();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const [method, setMethod] = useState("GET");
  const [path, setPath] = useState("/");
  const [hostHeader, setHostHeader] = useState(defaultHost ?? "");
  const [result, setResult] = useState<EdgeTestResult | null>(null);

  const send = async () => {
    setBusy(true);
    setError(null);
    const res = await run(
      () =>
        api<EdgeTestResult>("/api/cloudfront/distribution", {
          method: "PATCH",
          body: JSON.stringify({
            id: distributionId,
            kind: "test-edge",
            method,
            path,
            hostHeader: hostHeader.trim() || undefined,
          }),
        }),
      undefined,
      { inlineError: true },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      setResult(null);
      return;
    }
    setResult(res.value);
  };

  const headerRows = result ? Object.entries(result.headers).map(([name, value]) => ({ name, value })) : [];

  return (
    <Modal
      visible={visible}
      size="large"
      onDismiss={onDismiss}
      header={`Test CloudFront edge (${domainName})`}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Close
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void send()}>
              Send HTTP request
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <ColumnLayout columns={3}>
          <FormField label="Method">
            <Select
              selectedOption={{ label: method, value: method }}
              onChange={({ detail }) => setMethod(detail.selectedOption.value ?? "GET")}
              options={["GET", "HEAD", "POST", "OPTIONS"].map((m) => ({ label: m, value: m }))}
            />
          </FormField>
          <FormField label="Path">
            <Input value={path} onChange={({ detail }) => setPath(detail.value)} placeholder="/index.html" />
          </FormField>
          <FormField label="Host header (optional)">
            <Input
              value={hostHeader}
              onChange={({ detail }) => setHostHeader(detail.value)}
              placeholder={domainName}
            />
          </FormField>
        </ColumnLayout>

        <ActionErrorAlert error={error} />

        {result && (
          <SpaceBetween size="s">
            <Alert
              type={result.status >= 200 && result.status < 400 ? "success" : "warning"}
              header={`HTTP ${result.status} ${result.statusText} (${result.durationMs} ms)`}
            >
              <SpaceBetween direction="horizontal" size="xs">
                <span>{result.url}</span>
                {result.xCache && <Badge color={result.xCache.startsWith("Hit") ? "green" : "blue"}>{result.xCache}</Badge>}
              </SpaceBetween>
            </Alert>

            <Table
              variant="embedded"
              items={headerRows}
              columnDefinitions={[
                { id: "name", header: "Response header", cell: (h) => <b>{h.name}</b> },
                { id: "value", header: "Value", cell: (h) => h.value },
              ]}
              empty="No headers"
            />

            {result.body && (
              <Box variant="code">
                <pre style={{ margin: 0, maxHeight: 220, overflow: "auto", whiteSpace: "pre-wrap", fontSize: 12 }}>
                  {result.body}
                </pre>
              </Box>
            )}
          </SpaceBetween>
        )}
      </SpaceBetween>
    </Modal>
  );
}

export function CloudFrontTagsTab({
  distributionId,
  tags,
  onSaved,
}: {
  distributionId: string;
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
          empty="No tags on this distribution."
        />
      </Container>

      {editing && (
        <FormModal
          title="Manage distribution tags"
          submitLabel="Save tags"
          size="large"
          problem={s3TagsError(draft, 50)}
          onDismiss={() => setEditing(false)}
          onSubmit={async (run) => {
            const clean = draft.filter((t) => t.key.trim());
            const res = await run(
              () =>
                api("/api/cloudfront/distribution", {
                  method: "PATCH",
                  body: JSON.stringify({ id: distributionId, kind: "tags", tags: clean }),
                }),
              "Distribution tags updated.",
              { inlineError: true },
            );
            if (res.ok) {
              setEditing(false);
              refreshCloudFront();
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
