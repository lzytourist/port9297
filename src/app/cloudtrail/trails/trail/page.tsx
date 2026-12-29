"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Modal from "@cloudscape-design/components/modal";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { CloudTrailTagsTab, copyable, ctCrumbs, refreshCloudTrail, trailHref } from "@/components/cloudtrail";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { READ_WRITE_TYPES, type DeliveredTrailLogItem, type ReadWriteType, type TrailDetails } from "@/lib/cloudtrail";
import { formatBytes, formatDate } from "@/lib/format";

export default function TrailDetailPage() {
  return (
    <Suspense>
      <TrailDetailView />
    </Suspense>
  );
}

function TrailDetailView() {
  const params = useSearchParams();
  const name = params.get("name") ?? "";
  const router = useRouter();
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const { data: trail, isLoading, mutate } = useApi<TrailDetails>(
    name ? `/api/cloudtrail/trail?name=${encodeURIComponent(name)}` : null,
  );

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editingSel, setEditingSel] = useState(false);
  const [rwType, setRwType] = useState<ReadWriteType>("All");
  const [logPreview, setLogPreview] = useState<{ key: string; content: string } | null>(null);

  useBreadcrumbs(
    ctCrumbs(
      { text: "Trails", href: "/cloudtrail/trails" },
      { text: trail?.name || name || "Trail", href: trailHref(name) },
    ),
  );

  if (!name) return <Alert type="warning">No trail name specified.</Alert>;
  if (isLoading && !trail) return <Box padding="l">Loading trail…</Box>;
  if (!trail) return <Alert type="error">Trail not found.</Alert>;

  const openLogFile = async (log: DeliveredTrailLogItem) => {
    setBusy(true);
    const res = await run(() =>
      api<{ key: string; content: string }>(
        `/api/cloudtrail/trail?name=${encodeURIComponent(trail.name)}&logKey=${encodeURIComponent(log.key)}`,
      ),
    );
    setBusy(false);
    if (res.ok) setLogPreview(res.value);
  };

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description={trail.arn}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
            <Button
              loading={busy}
              onClick={async () => {
                setBusy(true);
                await run(
                  () =>
                    api("/api/cloudtrail/trail", {
                      method: "PATCH",
                      body: JSON.stringify({
                        name: trail.name,
                        kind: trail.isLogging ? "stop-logging" : "start-logging",
                      }),
                    }),
                  trail.isLogging ? `Stopped logging on ${trail.name}.` : `Started logging on ${trail.name}.`,
                );
                setBusy(false);
                refreshCloudTrail();
                void mutate();
              }}
            >
              {trail.isLogging ? "Stop logging" : "Start logging"}
            </Button>
            <Button onClick={() => setConfirmDelete(true)}>Delete</Button>
          </SpaceBetween>
        }
      >
        {trail.name}
      </Header>

      <Container header={<Header variant="h2">General details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Status">
            <StatusIndicator type={trail.isLogging ? "success" : "stopped"}>
              {trail.isLogging ? "Logging" : "Stopped"}
            </StatusIndicator>
          </Field>
          <Field label="Trail ARN">{copyable(trail.arn, "ARN")}</Field>
          <Field label="S3 bucket">
            <ConsoleLink href={`/s3/buckets/${encodeURIComponent(trail.s3BucketName)}`}>
              {trail.s3BucketName}
            </ConsoleLink>
          </Field>
          <Field label="Multi-region trail">{trail.isMultiRegionTrail ? "Yes" : "No"}</Field>
          <Field label="Global service events">{trail.includeGlobalServiceEvents ? "Yes" : "No"}</Field>
          <Field label="Log file validation">{trail.logFileValidationEnabled ? "Enabled" : "Disabled"}</Field>
          <Field label="Read/write selector">{trail.readWriteType}</Field>
          <Field label="Latest delivery">{trail.latestDeliveryTime ? formatDate(trail.latestDeliveryTime) : "-"}</Field>
          <Field label="S3 prefix">{trail.s3KeyPrefix || "-"}</Field>
        </ColumnLayout>
      </Container>

      <Tabs
        tabs={[
          {
            id: "logs",
            label: `Delivered S3 log files (${trail.deliveredLogs.length})`,
            content: (
              <Container
                header={
                  <Header
                    variant="h2"
                    description="Compressed .json.gz audit logs delivered by aws-emulator to this trail's S3 bucket. Click any object to decompress and inspect its CloudTrail Records JSON."
                    actions={<Button iconName="refresh" ariaLabel="Refresh logs" onClick={() => void mutate()} />}
                  >
                    Delivered S3 logs
                  </Header>
                }
              >
                <Table<DeliveredTrailLogItem>
                  variant="embedded"
                  items={trail.deliveredLogs}
                  columnDefinitions={[
                    {
                      id: "key",
                      header: "S3 object key",
                      cell: (l) => (
                        <Button variant="inline-link" loading={busy} onClick={() => void openLogFile(l)}>
                          {l.key}
                        </Button>
                      ),
                    },
                    { id: "size", header: "Compressed size", cell: (l) => formatBytes(l.size) },
                    { id: "mod", header: "Delivered at", cell: (l) => (l.lastModified ? formatDate(l.lastModified) : "-") },
                  ]}
                  empty="No delivered trail log objects yet. Perform API calls across the console and refresh."
                />
              </Container>
            ),
          },
          {
            id: "selectors",
            label: "Event selectors",
            content: (
              <Container
                header={
                  <Header
                    variant="h2"
                    actions={
                      <Button
                        onClick={() => {
                          setRwType(trail.readWriteType);
                          setEditingSel(true);
                        }}
                      >
                        Edit
                      </Button>
                    }
                  >
                    Management events
                  </Header>
                }
              >
                <ColumnLayout columns={2} variant="text-grid">
                  <Field label="API activity">{trail.readWriteType}</Field>
                  <Field label="Include management events">{trail.includeManagementEvents ? "Yes" : "No"}</Field>
                </ColumnLayout>
              </Container>
            ),
          },
          {
            id: "tags",
            label: `Tags (${trail.tags.length})`,
            content: <CloudTrailTagsTab trailName={trail.name} tags={trail.tags} onSaved={() => void mutate()} />,
          },
        ]}
      />

      {logPreview && (
        <Modal
          visible
          size="large"
          header={`Decompressed CloudTrail log: ${logPreview.key.split("/").pop()}`}
          onDismiss={() => setLogPreview(null)}
          footer={
            <Box float="right">
              <Button variant="primary" onClick={() => setLogPreview(null)}>
                Close
              </Button>
            </Box>
          }
        >
          <Box variant="code">
            <pre style={{ margin: 0, maxHeight: 440, overflow: "auto", whiteSpace: "pre-wrap", fontSize: 12 }}>
              {logPreview.content}
            </pre>
          </Box>
        </Modal>
      )}

      {editingSel && (
        <FormModal
          title="Edit management event selector"
          submitLabel="Save"
          onDismiss={() => setEditingSel(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/cloudtrail/trail", {
                  method: "PATCH",
                  body: JSON.stringify({
                    name: trail.name,
                    kind: "event-selectors",
                    readWriteType: rwType,
                    includeManagementEvents: true,
                  }),
                }),
              "Updated event selectors.",
              { inlineError: true },
            );
            if (res.ok) {
              setEditingSel(false);
              void mutate();
            }
            return res;
          }}
        >
          <FormField label="Read/write type">
            <Select
              selectedOption={{ label: rwType, value: rwType }}
              onChange={({ detail }) => setRwType((detail.selectedOption.value as ReadWriteType) ?? "All")}
              options={READ_WRITE_TYPES.map((t) => ({ label: t, value: t }))}
            />
          </FormField>
        </FormModal>
      )}

      <ConfirmModal
        visible={confirmDelete}
        title={`Delete trail ${trail.name}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          const res = await run(
            () => api("/api/cloudtrail/trail", { method: "DELETE", body: JSON.stringify({ name: trail.name }) }),
            `Deleted trail ${trail.name}.`,
          );
          if (res.ok) {
            refreshCloudTrail();
            router.push("/cloudtrail/trails");
          }
        }}
      >
        Delete trail <b>{trail.name}</b>?
      </ConfirmModal>
    </SpaceBetween>
  );
}
