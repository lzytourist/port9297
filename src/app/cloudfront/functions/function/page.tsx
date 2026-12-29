"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Badge from "@cloudscape-design/components/badge";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tabs from "@cloudscape-design/components/tabs";
import Textarea from "@cloudscape-design/components/textarea";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { cfCrumbs, copyable, fnHref, refreshCloudFront } from "@/components/cloudfront";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import {
  defaultFunctionTestEvent,
  type CloudFrontFunctionItem,
  type CloudFrontFunctionTestResult,
} from "@/lib/cloudfront";
import { formatDate } from "@/lib/format";

export default function CloudFrontFunctionDetailPage() {
  return (
    <Suspense>
      <CloudFrontFunctionDetailView />
    </Suspense>
  );
}

function CloudFrontFunctionDetailView() {
  const params = useSearchParams();
  const name = params.get("name") ?? "";
  const router = useRouter();
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const { data: fn, isLoading, mutate } = useApi<CloudFrontFunctionItem>(
    name ? `/api/cloudfront/functions?name=${encodeURIComponent(name)}&stage=DEVELOPMENT` : null,
  );

  const [codeDraft, setCodeDraft] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState<string | null>(null);
  const [testStage, setTestStage] = useState<"DEVELOPMENT" | "LIVE">("DEVELOPMENT");
  const [eventType, setEventType] = useState<"viewer-request" | "viewer-response">("viewer-response");
  const [eventJson, setEventJson] = useState(() => defaultFunctionTestEvent("viewer-response"));
  const [testResult, setTestResult] = useState<CloudFrontFunctionTestResult | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const code = codeDraft ?? fn?.code ?? "";
  const comment = commentDraft ?? fn?.comment ?? "";

  useBreadcrumbs(
    cfCrumbs(
      { text: "Functions", href: "/cloudfront/functions" },
      { text: fn?.name || name || "Function", href: fnHref(name) },
    ),
  );

  if (!name) return <Alert type="warning">No function name specified.</Alert>;
  if (isLoading && !fn) return <Box padding="l">Loading function…</Box>;
  if (!fn) return <Alert type="error">CloudFront Function not found.</Alert>;

  const save = async (publish: boolean) => {
    setBusy(true);
    await run(
      () =>
        api("/api/cloudfront/functions", {
          method: "PATCH",
          body: JSON.stringify({ kind: "update", name: fn.name, comment, runtime: fn.runtime, code, publish }),
        }),
      publish ? `Saved and published ${fn.name} to LIVE.` : `Saved ${fn.name} to DEVELOPMENT.`,
    );
    setBusy(false);
    refreshCloudFront();
    void mutate();
  };

  const runTest = async () => {
    setBusy(true);
    const res = await run(() =>
      api<CloudFrontFunctionTestResult>("/api/cloudfront/functions", {
        method: "PATCH",
        body: JSON.stringify({ kind: "test", name: fn.name, stage: testStage, eventJson }),
      }),
    );
    setBusy(false);
    if (res.ok) setTestResult(res.value);
  };

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description={fn.arn}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
            <Button onClick={() => setConfirmDelete(true)}>Delete</Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                await run(
                  () =>
                    api("/api/cloudfront/functions", {
                      method: "PATCH",
                      body: JSON.stringify({ kind: "publish", name: fn.name }),
                    }),
                  `Published ${fn.name} to LIVE.`,
                );
                setBusy(false);
                refreshCloudFront();
                void mutate();
              }}
            >
              Publish to LIVE
            </Button>
          </SpaceBetween>
        }
      >
        {fn.name}
      </Header>

      <Container header={<Header variant="h2">Details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="ARN">{copyable(fn.arn, "ARN")}</Field>
          <Field label="Runtime">{fn.runtime}</Field>
          <Field label="Status">
            <Badge color={fn.status === "UNPUBLISHED" ? "grey" : "green"}>{fn.status}</Badge>
          </Field>
          <Field label="Created">{fn.createdTime ? formatDate(fn.createdTime) : "-"}</Field>
          <Field label="Last modified">{fn.lastModifiedTime ? formatDate(fn.lastModifiedTime) : "-"}</Field>
          <Field label="ETag">{fn.eTag || "-"}</Field>
        </ColumnLayout>
      </Container>

      <Tabs
        tabs={[
          {
            id: "build",
            label: "Build",
            content: (
              <Container
                header={
                  <Header
                    variant="h2"
                    actions={
                      <SpaceBetween direction="horizontal" size="xs">
                        <Button loading={busy} onClick={() => void save(false)}>
                          Save changes (DEVELOPMENT)
                        </Button>
                        <Button variant="primary" loading={busy} onClick={() => void save(true)}>
                          Save & publish to LIVE
                        </Button>
                      </SpaceBetween>
                    }
                  >
                    Function code
                  </Header>
                }
              >
                <SpaceBetween size="m">
                  <FormField label="Description">
                    <Input value={comment} onChange={({ detail }) => setCommentDraft(detail.value)} />
                  </FormField>
                  <FormField label="JavaScript handler">
                    <Textarea rows={14} value={code} onChange={({ detail }) => setCodeDraft(detail.value)} />
                  </FormField>
                </SpaceBetween>
              </Container>
            ),
          },
          {
            id: "test",
            label: "Test",
            content: (
              <Container
                header={
                  <Header
                    variant="h2"
                    actions={
                      <Button variant="primary" loading={busy} onClick={() => void runTest()}>
                        Test function
                      </Button>
                    }
                  >
                    Test event
                  </Header>
                }
              >
                <SpaceBetween size="m">
                  <ColumnLayout columns={2}>
                    <FormField label="Stage">
                      <Select
                        selectedOption={{ label: testStage, value: testStage }}
                        onChange={({ detail }) => setTestStage((detail.selectedOption.value as "DEVELOPMENT" | "LIVE") ?? "DEVELOPMENT")}
                        options={[
                          { label: "DEVELOPMENT", value: "DEVELOPMENT" },
                          { label: "LIVE", value: "LIVE" },
                        ]}
                      />
                    </FormField>
                    <FormField label="Event type template">
                      <Select
                        selectedOption={{ label: eventType, value: eventType }}
                        onChange={({ detail }) => {
                          const next = (detail.selectedOption.value as "viewer-request" | "viewer-response") ?? "viewer-response";
                          setEventType(next);
                          setEventJson(defaultFunctionTestEvent(next));
                        }}
                        options={[
                          { label: "viewer-request", value: "viewer-request" },
                          { label: "viewer-response", value: "viewer-response" },
                        ]}
                      />
                    </FormField>
                  </ColumnLayout>

                  <FormField label="Event object JSON">
                    <Textarea rows={10} value={eventJson} onChange={({ detail }) => setEventJson(detail.value)} />
                  </FormField>

                  {testResult && (
                    <SpaceBetween size="s">
                      <Alert
                        type={testResult.errorMessage ? "error" : "success"}
                        header={
                          testResult.errorMessage
                            ? `Execution error: ${testResult.errorMessage}`
                            : `Test succeeded · Compute utilization: ${testResult.computeUtilization}%`
                        }
                      >
                        {testResult.executionLogs.length > 0 && (
                          <Box variant="code">Logs: {testResult.executionLogs.join("\n")}</Box>
                        )}
                      </Alert>
                      {testResult.functionOutput && (
                        <Box variant="code">
                          <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12 }}>
                            {testResult.functionOutput}
                          </pre>
                        </Box>
                      )}
                    </SpaceBetween>
                  )}
                </SpaceBetween>
              </Container>
            ),
          },
        ]}
      />

      <ConfirmModal
        visible={confirmDelete}
        title={`Delete function ${fn.name}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          const res = await run(
            () =>
              api("/api/cloudfront/functions", {
                method: "DELETE",
                body: JSON.stringify({ name: fn.name }),
              }),
            `Deleted CloudFront function ${fn.name}.`,
          );
          if (res.ok) {
            refreshCloudFront();
            router.push("/cloudfront/functions");
          }
        }}
      >
        Delete CloudFront Function <b>{fn.name}</b>?
      </ConfirmModal>
    </SpaceBetween>
  );
}
