"use client";

import { useState } from "react";
import Alert from "@cloudscape-design/components/alert";
import Badge from "@cloudscape-design/components/badge";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Textarea from "@cloudscape-design/components/textarea";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { formatBytesCompact } from "@/components/athena-glue";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import {
  SNAPSHOT_SECTION_LABELS,
  SNAPSHOT_SECTIONS,
  validateSnapshotBundle,
  type SnapshotImportReport,
  type SnapshotSection,
  type SnapshotSummaryItem,
} from "@/lib/platform";

interface SnapshotsListResponse {
  port: number;
  managed: boolean;
  snapshots: SnapshotSummaryItem[];
}

export default function SnapshotsPage() {
  useBreadcrumbs([{ text: "State snapshots", href: "/snapshots" }]);
  const run = useAction();

  const { data, isLoading, mutate } = useApi<SnapshotsListResponse>("/api/snapshots");
  const snapshots = data?.snapshots ?? [];

  const [selected, setSelected] = useState<SnapshotSummaryItem[]>([]);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lastReport, setLastReport] = useState<SnapshotImportReport | null>(null);

  // Capture form state
  const [snapName, setSnapName] = useState("");
  const [snapDesc, setSnapDesc] = useState("");
  const [sections, setSections] = useState<SnapshotSection[]>([...SNAPSHOT_SECTIONS]);

  // Import JSON form state
  const [importJson, setImportJson] = useState("");

  // Reset modal state
  const [resetSnapshotId, setResetSnapshotId] = useState("");

  const active = selected[0];

  const openCapture = () => {
    setSnapName(`snapshot-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`);
    setSnapDesc("");
    setSections([...SNAPSHOT_SECTIONS]);
    setCaptureOpen(true);
  };

  const toggleSection = (sec: SnapshotSection, checked: boolean) => {
    setSections((prev) => (checked ? [...new Set([...prev, sec])] : prev.filter((x) => x !== sec)));
  };

  const restoreSelected = async () => {
    if (!active) return;
    setBusy(true);
    const res = await run(
      () =>
        api<SnapshotImportReport>("/api/snapshots", {
          method: "POST",
          body: JSON.stringify({ kind: "import", snapshotId: active.id }),
        }),
      (r) => `Restored snapshot "${active.name}": ${r.created} created, ${r.skipped} skipped.`,
    );
    setBusy(false);
    if (res.ok) setLastReport(res.value);
  };

  const importProblem = (() => {
    if (!importJson.trim()) return "Paste a Port9297 snapshot JSON bundle or upload a .json file.";
    try {
      const parsed = JSON.parse(importJson);
      return validateSnapshotBundle(parsed);
    } catch {
      return "Snapshot file must be valid JSON.";
    }
  })();

  const resetOptions = [
    { value: "", label: "Empty reset (wipe all resources)" },
    ...snapshots.map((s) => ({
      value: s.id,
      label: `Reset & restore: ${s.name}`,
      description: `${s.totalResources} resources`,
    })),
  ];

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Export in-memory aws-emulator state to JSON snapshots, replay them into any instance, or reset a managed emulator."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
              <Button onClick={() => { setImportJson(""); setImportOpen(true); }}>
                Import JSON file
              </Button>
              <Button
                disabled={!data?.managed}
                onClick={() => { setResetSnapshotId(""); setResetOpen(true); }}
              >
                Reset emulator
              </Button>
              <Button variant="primary" onClick={openCapture}>
                Capture snapshot
              </Button>
            </SpaceBetween>
          }
        >
          State snapshots &amp; reset
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Active emulator</Header>}>
          <ColumnLayout columns={3} variant="text-grid">
            <Field label="Port">{data ? `127.0.0.1:${data.port}` : "-"}</Field>
            <Field label="Lifecycle">
              {data?.managed ? (
                <StatusIndicator type="success">Managed by Port9297 (reset enabled)</StatusIndicator>
              ) : (
                <StatusIndicator type="info">Started outside Port9297 (capture &amp; import only)</StatusIndicator>
              )}
            </Field>
            <Field label="Saved snapshots">{snapshots.length}</Field>
          </ColumnLayout>
        </Container>

        {lastReport && (
          <Alert
            type={lastReport.errors.length > 0 ? "warning" : "success"}
            dismissible
            onDismiss={() => setLastReport(null)}
            header={`Restore summary: ${lastReport.created} created, ${lastReport.skipped} skipped, ${lastReport.errors.length} error(s)`}
          >
            <SpaceBetween size="xs">
              <div>
                {lastReport.perSection
                  .map((s) => `${s.section}: +${s.created}${s.skipped ? ` (${s.skipped} skipped)` : ""}`)
                  .join(" · ")}
              </div>
              {lastReport.errors.length > 0 && (
                <Box variant="code" fontSize="body-s">
                  {lastReport.errors.slice(0, 5).join("\n")}
                </Box>
              )}
            </SpaceBetween>
          </Alert>
        )}

        <Table
          loading={isLoading}
          items={snapshots}
          selectionType="single"
          selectedItems={selected}
          onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
          trackBy="id"
          header={
            <Header
              variant="h2"
              counter={`(${snapshots.length})`}
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Button disabled={!active} loading={busy} onClick={() => void restoreSelected()}>
                    Restore into emulator
                  </Button>
                  <Button
                    disabled={!active}
                    onClick={() => {
                      if (active) {
                        window.open(`/api/snapshots?id=${encodeURIComponent(active.id)}&download=1`, "_blank");
                      }
                    }}
                  >
                    Download JSON
                  </Button>
                  <Button disabled={!active} onClick={() => setConfirmDelete(true)}>
                    Delete
                  </Button>
                </SpaceBetween>
              }
            >
              Saved snapshots
            </Header>
          }
          empty={
            <Box textAlign="center" color="inherit" padding="l">
              <b>No saved snapshots</b>
              <Box variant="p" color="text-body-secondary">
                Capture your current emulator resources (S3, DynamoDB, Lambda, SQS, SNS, SSM, Secrets, IAM, EventBridge, Route 53) so you can replay them anytime.
              </Box>
              <Button onClick={openCapture}>Capture snapshot</Button>
            </Box>
          }
          columnDefinitions={[
            { id: "name", header: "Snapshot name", cell: (s) => <b>{s.name}</b> },
            { id: "desc", header: "Description", cell: (s) => s.description || "-" },
            {
              id: "counts",
              header: "Captured resources",
              cell: (s) => (
                <SpaceBetween direction="horizontal" size="xxs">
                  {Object.entries(s.counts)
                    .filter(([, n]) => n > 0)
                    .slice(0, 6)
                    .map(([k, n]) => (
                      <Badge key={k}>
                        {k}: {n}
                      </Badge>
                    ))}
                </SpaceBetween>
              ),
            },
            { id: "size", header: "Size", cell: (s) => formatBytesCompact(s.sizeBytes) },
            { id: "created", header: "Created", cell: (s) => formatDate(s.createdAt) },
          ]}
        />

        {captureOpen && (
          <FormModal
            title="Capture state snapshot"
            submitLabel="Capture snapshot"
            size="large"
            problem={!snapName.trim() ? "Enter a snapshot name." : sections.length === 0 ? "Select at least one resource type." : null}
            onDismiss={() => setCaptureOpen(false)}
            onSubmit={async (runModal) => {
              const res = await runModal(
                () =>
                  api<{ summary: SnapshotSummaryItem }>("/api/snapshots", {
                    method: "POST",
                    body: JSON.stringify({
                      kind: "export",
                      name: snapName,
                      description: snapDesc,
                      sections,
                      saveToDisk: true,
                    }),
                  }),
                (r) => `Captured snapshot "${r.summary.name}" (${r.summary.totalResources} resources).`,
                { inlineError: true },
              );
              if (res.ok) {
                setCaptureOpen(false);
                void mutate();
              }
              return res;
            }}
          >
            <SpaceBetween size="m">
              <FormField label="Snapshot name">
                <Input value={snapName} onChange={({ detail }) => setSnapName(detail.value)} />
              </FormField>
              <FormField label="Description - optional">
                <Input value={snapDesc} placeholder="Baseline lab setup" onChange={({ detail }) => setSnapDesc(detail.value)} />
              </FormField>
              <FormField label="Services to include">
                <ColumnLayout columns={2}>
                  {SNAPSHOT_SECTIONS.map((sec) => (
                    <Checkbox
                      key={sec}
                      checked={sections.includes(sec)}
                      onChange={({ detail }) => toggleSection(sec, detail.checked)}
                    >
                      {SNAPSHOT_SECTION_LABELS[sec]}
                    </Checkbox>
                  ))}
                </ColumnLayout>
              </FormField>
            </SpaceBetween>
          </FormModal>
        )}

        {importOpen && (
          <FormModal
            title="Import snapshot JSON"
            submitLabel="Import into emulator"
            size="large"
            problem={importProblem}
            onDismiss={() => setImportOpen(false)}
            onSubmit={async (runModal) => {
              const bundle = JSON.parse(importJson);
              const res = await runModal(
                () =>
                  api<SnapshotImportReport>("/api/snapshots", {
                    method: "POST",
                    body: JSON.stringify({ kind: "import", bundle }),
                  }),
                (r) => `Imported snapshot: ${r.created} created, ${r.skipped} skipped.`,
                { inlineError: true },
              );
              if (res.ok) {
                setImportOpen(false);
                setLastReport(res.value);
              }
              return res;
            }}
          >
            <SpaceBetween size="m">
              <FormField label="Load from local .json file">
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      if (typeof reader.result === "string") setImportJson(reader.result);
                    };
                    reader.readAsText(file);
                  }}
                />
              </FormField>
              <FormField label="Snapshot JSON bundle">
                <Textarea
                  rows={10}
                  value={importJson}
                  placeholder='{"format":"port9297-snapshot","version":1,...}'
                  onChange={({ detail }) => setImportJson(detail.value)}
                />
              </FormField>
            </SpaceBetween>
          </FormModal>
        )}

        {resetOpen && (
          <FormModal
            title="Reset managed emulator"
            submitLabel="Reset emulator"
            onDismiss={() => setResetOpen(false)}
            onSubmit={async (runModal) => {
              const res = await runModal(
                () =>
                  api<{ port: number; report: SnapshotImportReport | null }>("/api/snapshots", {
                    method: "POST",
                    body: JSON.stringify({
                      kind: "reset",
                      snapshotId: resetSnapshotId || undefined,
                    }),
                  }),
                (r) =>
                  r.report
                    ? `Reset emulator on port ${r.port} and restored ${r.report.created} resources.`
                    : `Reset emulator on port ${r.port} to a clean empty state.`,
                { inlineError: true },
              );
              if (res.ok) {
                setResetOpen(false);
                if (res.value.report) setLastReport(res.value.report);
                void mutate();
              }
              return res;
            }}
          >
            <SpaceBetween size="m">
              <Alert type="warning">
                This restarts the managed emulator on port <b>{data?.port}</b>, wiping all current in-memory resources.
              </Alert>
              <FormField label="After restart">
                <Select
                  selectedOption={resetOptions.find((o) => o.value === resetSnapshotId) ?? resetOptions[0]}
                  options={resetOptions}
                  onChange={({ detail }) => setResetSnapshotId(detail.selectedOption.value ?? "")}
                />
              </FormField>
            </SpaceBetween>
          </FormModal>
        )}

        {confirmDelete && active && (
          <ConfirmModal
            visible
            title="Delete snapshot"
            confirmLabel="Delete"
            onDismiss={() => setConfirmDelete(false)}
            onConfirm={async () => {
              const res = await run(
                () => api(`/api/snapshots?id=${encodeURIComponent(active.id)}`, { method: "DELETE" }),
                `Deleted snapshot "${active.name}".`,
              );
              if (res.ok) {
                setSelected([]);
                setConfirmDelete(false);
                void mutate();
              }
            }}
          >
            Delete saved snapshot <b>{active.name}</b> from disk?
          </ConfirmModal>
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}
