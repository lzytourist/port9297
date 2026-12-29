"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import {
  athenaEditorHref,
  glueCrumbs,
  glueTableHref,
  GlueTableTagsTab,
  refreshAthenaGlue,
} from "@/components/athena-glue";
import { api } from "@/lib/api";
import {
  s3ObjectHrefFromUri,
  type GluePartitionItem,
  type GlueTableDetails,
} from "@/lib/athena-glue";
import { formatDate } from "@/lib/format";

function GlueTableDetailView() {
  const searchParams = useSearchParams();
  const database = searchParams.get("database") ?? "";
  const name = searchParams.get("name") ?? "";
  const router = useRouter();
  const run = useAction();

  useBreadcrumbs(
    glueCrumbs(
      { text: "Tables", href: "/glue/tables" },
      { text: name || "Table", href: glueTableHref(database, name) },
    ),
  );

  const { data: detail, isLoading, error, mutate } = useApi<GlueTableDetails>(
    database && name
      ? `/api/glue/tables?database=${encodeURIComponent(database)}&name=${encodeURIComponent(name)}`
      : null,
  );

  const [addPartOpen, setAddPartOpen] = useState(false);
  const [partValues, setPartValues] = useState<string[]>([]);
  const [partLocation, setPartLocation] = useState("");
  const [selectedPart, setSelectedPart] = useState<GluePartitionItem[]>([]);
  const [confirmDeletePart, setConfirmDeletePart] = useState(false);
  const [confirmDeleteTable, setConfirmDeleteTable] = useState(false);

  if (!database || !name) {
    return <Alert type="error">Specify both database and table name.</Alert>;
  }
  if (error) {
    return <Alert type="error">{error.message}</Alert>;
  }

  const activePart = selectedPart[0];

  const openAddPart = () => {
    if (!detail) return;
    setPartValues(detail.partitionKeys.map(() => ""));
    setPartLocation(detail.location);
    setAddPartOpen(true);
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
                variant="primary"
                disabled={!detail}
                onClick={() => router.push(athenaEditorHref({ database, table: name }))}
              >
                Query in Athena
              </Button>
              <Button disabled={!detail} onClick={() => setConfirmDeleteTable(true)}>
                Delete
              </Button>
            </SpaceBetween>
          }
        >
          {database}.{name}
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Table overview</Header>}>
          {isLoading || !detail ? (
            <StatusIndicator type="loading">Loading table</StatusIndicator>
          ) : (
            <ColumnLayout columns={4} variant="text-grid">
              <Field label="Database">{detail.databaseName}</Field>
              <Field label="Classification">{detail.classification.toUpperCase()}</Field>
              <Field label="Table type">{detail.tableType}</Field>
              <Field label="S3 Location">
                {detail.location && s3ObjectHrefFromUri(detail.location) ? (
                  <ConsoleLink href={s3ObjectHrefFromUri(detail.location)!}>{detail.location}</ConsoleLink>
                ) : (
                  detail.location || "-"
                )}
              </Field>
              <Field label="SerDe library">{detail.serdeLibrary || "-"}</Field>
              <Field label="Input format">{detail.inputFormat || "-"}</Field>
              <Field label="Delimiter">{detail.delimiter ? JSON.stringify(detail.delimiter) : "-"}</Field>
              <Field label="Updated">{detail.updatedAt ? formatDate(detail.updatedAt) : "-"}</Field>
            </ColumnLayout>
          )}
        </Container>

        {detail && (
          <Tabs
            tabs={[
              {
                id: "schema",
                label: `Schema (${detail.columns.length})`,
                content: (
                  <SpaceBetween size="m">
                    <Table
                      variant="embedded"
                      items={detail.columns}
                      header={<Header variant="h3">Columns</Header>}
                      columnDefinitions={[
                        { id: "idx", header: "#", cell: (c) => detail.columns.indexOf(c) + 1 },
                        { id: "name", header: "Column name", cell: (c) => <b>{c.name}</b> },
                        { id: "type", header: "Data type", cell: (c) => c.type },
                        { id: "comment", header: "Comment", cell: (c) => c.comment || "-" },
                      ]}
                    />

                    {detail.partitionKeys.length > 0 && (
                      <Table
                        variant="embedded"
                        items={detail.partitionKeys}
                        header={<Header variant="h3">Partition keys</Header>}
                        columnDefinitions={[
                          { id: "name", header: "Partition key", cell: (c) => <b>{c.name}</b> },
                          { id: "type", header: "Data type", cell: (c) => c.type },
                        ]}
                      />
                    )}
                  </SpaceBetween>
                ),
              },
              {
                id: "partitions",
                label: `Partitions (${detail.partitions.length})`,
                content: (
                  <SpaceBetween size="m">
                    {detail.partitionKeys.length === 0 ? (
                      <Alert type="info">
                        This table has no partition keys defined, so partitions cannot be registered on it.
                      </Alert>
                    ) : (
                      <Table
                        variant="embedded"
                        items={detail.partitions}
                        selectionType="single"
                        selectedItems={selectedPart}
                        onSelectionChange={({ detail: ev }) => setSelectedPart(ev.selectedItems)}
                        trackBy={(p) => p.values.join("|")}
                        header={
                          <Header
                            variant="h3"
                            counter={`(${detail.partitions.length})`}
                            actions={
                              <SpaceBetween direction="horizontal" size="xs">
                                <Button disabled={!activePart} onClick={() => setConfirmDeletePart(true)}>
                                  Delete partition
                                </Button>
                                <Button variant="primary" onClick={openAddPart}>
                                  Add partition
                                </Button>
                              </SpaceBetween>
                            }
                          >
                            Partitions
                          </Header>
                        }
                        empty={
                          <Box textAlign="center" color="inherit" padding="m">
                            No partitions registered yet.
                          </Box>
                        }
                        columnDefinitions={[
                          {
                            id: "values",
                            header: `Values (${detail.partitionKeys.map((k) => k.name).join(", ")})`,
                            cell: (p) => <b>{p.values.join(" / ")}</b>,
                          },
                          {
                            id: "loc",
                            header: "Location",
                            cell: (p) =>
                              p.location && s3ObjectHrefFromUri(p.location) ? (
                                <ConsoleLink href={s3ObjectHrefFromUri(p.location)!}>{p.location}</ConsoleLink>
                              ) : (
                                p.location || "-"
                              ),
                          },
                          {
                            id: "created",
                            header: "Created",
                            cell: (p) => (p.createdAt ? formatDate(p.createdAt) : "-"),
                          },
                        ]}
                      />
                    )}
                  </SpaceBetween>
                ),
              },
              {
                id: "tags",
                label: `Tags (${detail.tags.length})`,
                content: (
                  <GlueTableTagsTab
                    databaseName={detail.databaseName}
                    tableName={detail.name}
                    tags={detail.tags}
                    onSaved={() => void mutate()}
                  />
                ),
              },
            ]}
          />
        )}

        {addPartOpen && detail && (
          <FormModal
            title="Add partition"
            submitLabel="Add partition"
            problem={
              partValues.some((v) => !v.trim())
                ? "Enter a value for every partition key."
                : !partLocation.trim().startsWith("s3://")
                  ? "Enter a valid s3:// partition location."
                  : null
            }
            onDismiss={() => setAddPartOpen(false)}
            onSubmit={async (runModal) => {
              const res = await runModal(
                () =>
                  api("/api/glue/tables", {
                    method: "POST",
                    body: JSON.stringify({
                      kind: "add-partition",
                      databaseName: detail.databaseName,
                      tableName: detail.name,
                      values: partValues,
                      location: partLocation,
                    }),
                  }),
                `Added partition (${partValues.join(", ")}).`,
                { inlineError: true },
              );
              if (res.ok) {
                setAddPartOpen(false);
                refreshAthenaGlue();
                void mutate();
              }
              return res;
            }}
          >
            <SpaceBetween size="m">
              {detail.partitionKeys.map((pk, idx) => (
                <FormField key={pk.name} label={`Partition key: ${pk.name} (${pk.type})`}>
                  <Input
                    value={partValues[idx] ?? ""}
                    placeholder="2026-12"
                    onChange={({ detail: ev }) =>
                      setPartValues(partValues.map((v, i) => (i === idx ? ev.value : v)))
                    }
                  />
                </FormField>
              ))}
              <FormField label="S3 partition location">
                <Input
                  value={partLocation}
                  placeholder="s3://my-bucket/table/dt=2026-12/"
                  onChange={({ detail: ev }) => setPartLocation(ev.value)}
                />
              </FormField>
            </SpaceBetween>
          </FormModal>
        )}

        {confirmDeletePart && activePart && detail && (
          <ConfirmModal
            visible
            title="Delete partition"
            confirmLabel="Delete"
            onDismiss={() => setConfirmDeletePart(false)}
            onConfirm={async () => {
              const res = await run(
                () =>
                  api(
                    `/api/glue/tables?database=${encodeURIComponent(detail.databaseName)}&name=${encodeURIComponent(detail.name)}&partition=${encodeURIComponent(JSON.stringify(activePart.values))}`,
                    { method: "DELETE" },
                  ),
                `Deleted partition (${activePart.values.join(", ")}).`,
              );
              if (res.ok) {
                setSelectedPart([]);
                setConfirmDeletePart(false);
                refreshAthenaGlue();
                void mutate();
              }
            }}
          >
            Delete partition <b>{activePart.values.join(" / ")}</b>?
          </ConfirmModal>
        )}

        {confirmDeleteTable && detail && (
          <ConfirmModal
            visible
            title="Delete table"
            confirmLabel="Delete"
            onDismiss={() => setConfirmDeleteTable(false)}
            onConfirm={async () => {
              const res = await run(
                () =>
                  api(
                    `/api/glue/tables?database=${encodeURIComponent(detail.databaseName)}&name=${encodeURIComponent(detail.name)}`,
                    { method: "DELETE" },
                  ),
                `Deleted table ${detail.databaseName}.${detail.name}.`,
              );
              if (res.ok) {
                refreshAthenaGlue();
                router.push("/glue/tables");
              }
            }}
          >
            Delete table <b>{detail.databaseName}.{detail.name}</b>?
          </ConfirmModal>
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}

export default function GlueTableDetailPage() {
  return (
    <Suspense fallback={<StatusIndicator type="loading">Loading table</StatusIndicator>}>
      <GlueTableDetailView />
    </Suspense>
  );
}
