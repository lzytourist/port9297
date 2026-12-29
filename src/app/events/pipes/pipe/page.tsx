"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import ConfirmModal from "@/components/ConfirmModal";
import { eventsCrumbs } from "@/components/events";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field, S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import {
  copyable,
  pipeHref,
  PipeStateBadge,
  refreshSchedulerPipes,
  TargetArnLink,
} from "@/components/scheduler-pipes";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { s3TagsError } from "@/lib/s3";
import {
  isPipeTransitioning,
  type PipeItem,
  type TagPair,
} from "@/lib/scheduler-pipes";

function PipeDetailView() {
  const searchParams = useSearchParams();
  const name = searchParams.get("name") ?? "";
  const router = useRouter();
  const run = useAction();

  useBreadcrumbs(
    eventsCrumbs(
      { text: "Pipes", href: "/events/pipes" },
      { text: name || "Pipe", href: pipeHref(name) },
    ),
  );

  const { data: detail, isLoading, error, mutate } = useApi<PipeItem>(
    name ? `/api/events/pipes?name=${encodeURIComponent(name)}` : null,
    {
      refreshInterval: (d) => (d && isPipeTransitioning(d.currentState) ? 2000 : 0),
    },
  );

  const [busy, setBusy] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [tagsDraft, setTagsDraft] = useState<TagPair[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!name) return <Alert type="error">No pipe name specified.</Alert>;
  if (error) return <Alert type="error">{error.message}</Alert>;

  const toggleState = async (kind: "start" | "stop") => {
    if (!detail) return;
    setBusy(true);
    const res = await run(
      () =>
        api("/api/events/pipes", {
          method: "POST",
          body: JSON.stringify({ kind, name: detail.name }),
        }),
      kind === "start" ? `Starting pipe ${detail.name}.` : `Stopping pipe ${detail.name}.`,
    );
    setBusy(false);
    if (res.ok) {
      refreshSchedulerPipes();
      void mutate();
    }
  };

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
              <Button
                disabled={!detail || detail.currentState === "RUNNING" || isPipeTransitioning(detail.currentState)}
                loading={busy}
                onClick={() => void toggleState("start")}
              >
                Start
              </Button>
              <Button
                disabled={!detail || detail.currentState === "STOPPED" || isPipeTransitioning(detail.currentState)}
                loading={busy}
                onClick={() => void toggleState("stop")}
              >
                Stop
              </Button>
              <Button disabled={!detail} onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            </SpaceBetween>
          }
        >
          {name}
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Pipe summary</Header>}>
          {isLoading || !detail ? (
            <StatusIndicator type="loading">Loading pipe</StatusIndicator>
          ) : (
            <ColumnLayout columns={4} variant="text-grid">
              <Field label="Current state">
                <PipeStateBadge state={detail.currentState} />
              </Field>
              <Field label="Desired state">{detail.desiredState}</Field>
              <Field label="State reason">{detail.stateReason || "-"}</Field>
              <Field label="Last modified">{detail.lastModifiedAt ? formatDate(detail.lastModifiedAt) : "-"}</Field>
              <Field label="ARN">{detail.arn ? copyable(detail.arn, "ARN") : "-"}</Field>
              <Field label="Execution role">{detail.roleArn ? copyable(detail.roleArn, "Role ARN") : "-"}</Field>
              <Field label="Description">{detail.description || "-"}</Field>
            </ColumnLayout>
          )}
        </Container>

        {detail && (
          <Tabs
            tabs={[
              {
                id: "pipeline",
                label: "Pipeline stages",
                content: (
                  <ColumnLayout columns={2}>
                    <Container header={<Header variant="h3">1. Source</Header>}>
                      <SpaceBetween size="s">
                        <Field label="Resource">
                          <TargetArnLink arn={detail.sourceArn} />
                        </Field>
                        <Field label="Batch size">{detail.batchSize ?? "-"}</Field>
                        {detail.startingPosition && <Field label="Starting position">{detail.startingPosition}</Field>}
                      </SpaceBetween>
                    </Container>

                    <Container header={<Header variant="h3">2. Filtering</Header>}>
                      {detail.filterPatterns.length > 0 ? (
                        <SpaceBetween size="xs">
                          {detail.filterPatterns.map((pat, idx) => (
                            <Box key={idx} variant="code">
                              <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12 }}>{pat}</pre>
                            </Box>
                          ))}
                        </SpaceBetween>
                      ) : (
                        <Box color="text-body-secondary">No filter criteria configured (all events pass through).</Box>
                      )}
                    </Container>

                    <Container header={<Header variant="h3">3. Enrichment</Header>}>
                      {detail.enrichmentArn ? (
                        <Field label="Lambda function">
                          <TargetArnLink arn={detail.enrichmentArn} />
                        </Field>
                      ) : (
                        <Box color="text-body-secondary">No enrichment configured.</Box>
                      )}
                    </Container>

                    <Container header={<Header variant="h3">4. Target</Header>}>
                      <SpaceBetween size="s">
                        <Field label="Resource">
                          <TargetArnLink arn={detail.targetArn} />
                        </Field>
                        {detail.targetInputTemplate && (
                          <Field label="Input template">
                            <Box variant="code">{detail.targetInputTemplate}</Box>
                          </Field>
                        )}
                      </SpaceBetween>
                    </Container>
                  </ColumnLayout>
                ),
              },
              {
                id: "tags",
                label: `Tags (${detail.tags.length})`,
                content: (
                  <Table
                    variant="embedded"
                    items={detail.tags}
                    empty={
                      <Box textAlign="center" color="inherit" padding="m">
                        No tags configured on this pipe.
                      </Box>
                    }
                    header={
                      <Header
                        variant="h3"
                        counter={`(${detail.tags.length})`}
                        actions={
                          <Button
                            onClick={() => {
                              setTagsDraft(detail.tags.map((t) => ({ ...t })));
                              setTagsOpen(true);
                            }}
                          >
                            Manage tags
                          </Button>
                        }
                      >
                        Tags
                      </Header>
                    }
                    columnDefinitions={[
                      { id: "key", header: "Key", cell: (t) => t.key },
                      { id: "value", header: "Value", cell: (t) => t.value || "-" },
                    ]}
                  />
                ),
              },
            ]}
          />
        )}

        {tagsOpen && detail && (
          <FormModal
            title={`Manage tags: ${detail.name}`}
            submitLabel="Save tags"
            size="large"
            problem={s3TagsError(tagsDraft, 50)}
            onDismiss={() => setTagsOpen(false)}
            onSubmit={async (runModal) => {
              const res = await runModal(
                () =>
                  api("/api/events/pipes", {
                    method: "PATCH",
                    body: JSON.stringify({ kind: "tags", arn: detail.arn, tags: tagsDraft }),
                  }),
                `Updated tags for pipe ${detail.name}.`,
                { inlineError: true },
              );
              if (res.ok) {
                setTagsOpen(false);
                refreshSchedulerPipes();
                void mutate();
              }
              return res;
            }}
          >
            <S3TagsEditor tags={tagsDraft} onChange={setTagsDraft} max={50} />
          </FormModal>
        )}

        {confirmDelete && detail && (
          <ConfirmModal
            visible
            title="Delete pipe"
            confirmLabel="Delete"
            onDismiss={() => setConfirmDelete(false)}
            onConfirm={async () => {
              const res = await run(
                () => api(`/api/events/pipes?name=${encodeURIComponent(detail.name)}`, { method: "DELETE" }),
                `Deleted pipe ${detail.name}.`,
              );
              if (res.ok) {
                refreshSchedulerPipes();
                router.push("/events/pipes");
              }
            }}
          >
            Delete pipe <b>{detail.name}</b>?
          </ConfirmModal>
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}

export default function PipeDetailPage() {
  return (
    <Suspense fallback={<StatusIndicator type="loading">Loading pipe</StatusIndicator>}>
      <PipeDetailView />
    </Suspense>
  );
}
