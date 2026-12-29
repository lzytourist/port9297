"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ContentLayout from "@cloudscape-design/components/content-layout";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import Textarea from "@cloudscape-design/components/textarea";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { FormModal } from "@/components/secrets";
import {
  athenaCrumbs,
  athenaEditorHref,
  refreshAthenaGlue,
} from "@/components/athena-glue";
import { api } from "@/lib/api";
import type {
  AthenaNamedQueryItem,
  AthenaPreparedStatementItem,
  AthenaWorkGroupItem,
} from "@/lib/athena-glue";
import { formatDate } from "@/lib/format";

interface SavedResponse {
  namedQueries: AthenaNamedQueryItem[];
  preparedStatements: AthenaPreparedStatementItem[];
}

export default function AthenaSavedQueriesPage() {
  useBreadcrumbs(athenaCrumbs({ text: "Saved queries", href: "/athena/saved-queries" }));
  const router = useRouter();
  const run = useAction();

  const [workGroup, setWorkGroup] = useState("primary");
  const { data: workGroups = [] } = useApi<AthenaWorkGroupItem[]>("/api/athena/workgroups");
  const { data, isLoading, mutate } = useApi<SavedResponse>(
    `/api/athena/saved-queries?workGroup=${encodeURIComponent(workGroup)}`,
  );

  const namedQueries = data?.namedQueries ?? [];
  const preparedStatements = data?.preparedStatements ?? [];

  const [selectedNamed, setSelectedNamed] = useState<AthenaNamedQueryItem[]>([]);
  const [selectedPrepared, setSelectedPrepared] = useState<AthenaPreparedStatementItem[]>([]);
  const [createKind, setCreateKind] = useState<"named" | "prepared" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<"named" | "prepared" | null>(null);

  // Form fields
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [database, setDatabase] = useState("sample_lake");
  const [sqlText, setSqlText] = useState("");

  const activeNamed = selectedNamed[0];
  const activePrepared = selectedPrepared[0];
  const wgOptions = (workGroups.length ? workGroups : [{ name: "primary" }]).map((w) => ({
    value: w.name,
    label: `Workgroup: ${w.name}`,
  }));

  const openCreate = (kind: "named" | "prepared") => {
    setName("");
    setDescription("");
    setDatabase("sample_lake");
    setSqlText(kind === "prepared" ? "SELECT * FROM orders WHERE customer = ?" : "SELECT * FROM orders LIMIT 25");
    setCreateKind(kind);
  };

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Reusable saved SQL queries and parameterized prepared statements scoped to an Athena workgroup."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Select
                selectedOption={wgOptions.find((o) => o.value === workGroup) ?? { value: workGroup, label: `Workgroup: ${workGroup}` }}
                options={wgOptions}
                onChange={({ detail }) => {
                  if (detail.selectedOption.value) {
                    setWorkGroup(detail.selectedOption.value);
                    setSelectedNamed([]);
                    setSelectedPrepared([]);
                  }
                }}
              />
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
            </SpaceBetween>
          }
        >
          Saved queries &amp; prepared statements
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Tabs
          tabs={[
            {
              id: "named",
              label: `Saved queries (${namedQueries.length})`,
              content: (
                <Table
                  loading={isLoading}
                  items={namedQueries}
                  selectionType="single"
                  selectedItems={selectedNamed}
                  onSelectionChange={({ detail }) => setSelectedNamed(detail.selectedItems)}
                  trackBy="id"
                  header={
                    <Header
                      variant="h2"
                      actions={
                        <SpaceBetween direction="horizontal" size="xs">
                          <Button
                            disabled={!activeNamed}
                            onClick={() => {
                              if (activeNamed) {
                                router.push(
                                  athenaEditorHref({
                                    database: activeNamed.database,
                                    query: activeNamed.queryString,
                                    workGroup: activeNamed.workGroup,
                                  }),
                                );
                              }
                            }}
                          >
                            Open in Query editor
                          </Button>
                          <Button disabled={!activeNamed} onClick={() => setConfirmDelete("named")}>
                            Delete
                          </Button>
                          <Button variant="primary" onClick={() => openCreate("named")}>
                            Create saved query
                          </Button>
                        </SpaceBetween>
                      }
                    >
                      Saved queries
                    </Header>
                  }
                  empty={
                    <Box textAlign="center" color="inherit" padding="l">
                      <b>No saved queries</b>
                      <Box variant="p" color="text-body-secondary">
                        Save frequently used SQL queries in workgroup {workGroup}.
                      </Box>
                      <Button onClick={() => openCreate("named")}>Create saved query</Button>
                    </Box>
                  }
                  columnDefinitions={[
                    { id: "name", header: "Name", cell: (q) => <b>{q.name}</b> },
                    { id: "db", header: "Database", cell: (q) => q.database },
                    { id: "desc", header: "Description", cell: (q) => q.description || "-" },
                    {
                      id: "sql",
                      header: "Query",
                      cell: (q) => (
                        <Box variant="code" fontSize="body-s">
                          {q.queryString.length > 90 ? `${q.queryString.slice(0, 90)}…` : q.queryString}
                        </Box>
                      ),
                    },
                  ]}
                />
              ),
            },
            {
              id: "prepared",
              label: `Prepared statements (${preparedStatements.length})`,
              content: (
                <Table
                  loading={isLoading}
                  items={preparedStatements}
                  selectionType="single"
                  selectedItems={selectedPrepared}
                  onSelectionChange={({ detail }) => setSelectedPrepared(detail.selectedItems)}
                  trackBy="name"
                  header={
                    <Header
                      variant="h2"
                      actions={
                        <SpaceBetween direction="horizontal" size="xs">
                          <Button
                            disabled={!activePrepared}
                            onClick={() => {
                              if (activePrepared) {
                                router.push(
                                  athenaEditorHref({
                                    query: `EXECUTE ${activePrepared.name} USING 'Ada Lovelace'`,
                                    workGroup: activePrepared.workGroup,
                                  }),
                                );
                              }
                            }}
                          >
                            Run EXECUTE in editor
                          </Button>
                          <Button disabled={!activePrepared} onClick={() => setConfirmDelete("prepared")}>
                            Delete
                          </Button>
                          <Button variant="primary" onClick={() => openCreate("prepared")}>
                            Create prepared statement
                          </Button>
                        </SpaceBetween>
                      }
                    >
                      Prepared statements
                    </Header>
                  }
                  empty={
                    <Box textAlign="center" color="inherit" padding="l">
                      <b>No prepared statements</b>
                      <Box variant="p" color="text-body-secondary">
                        Create parameterized SQL statements using <code>?</code> placeholders.
                      </Box>
                      <Button onClick={() => openCreate("prepared")}>Create prepared statement</Button>
                    </Box>
                  }
                  columnDefinitions={[
                    { id: "name", header: "Statement name", cell: (p) => <b>{p.name}</b> },
                    { id: "desc", header: "Description", cell: (p) => p.description || "-" },
                    {
                      id: "sql",
                      header: "SQL statement",
                      cell: (p) => <Box variant="code" fontSize="body-s">{p.queryStatement}</Box>,
                    },
                    {
                      id: "updated",
                      header: "Last modified",
                      cell: (p) => (p.lastModifiedAt ? formatDate(p.lastModifiedAt) : "-"),
                    },
                  ]}
                />
              ),
            },
          ]}
        />

        {createKind && (
          <FormModal
            title={createKind === "named" ? "Create saved query" : "Create prepared statement"}
            submitLabel="Create"
            size="large"
            problem={!name.trim() ? "Enter a name." : !sqlText.trim() ? "Enter a SQL statement." : null}
            onDismiss={() => setCreateKind(null)}
            onSubmit={async (runModal) => {
              const body =
                createKind === "named"
                  ? { kind: "named", name, description, database, workGroup, queryString: sqlText }
                  : { kind: "prepared", name, description, workGroup, queryStatement: sqlText };
              const res = await runModal(
                () => api("/api/athena/saved-queries", { method: "POST", body: JSON.stringify(body) }),
                createKind === "named"
                  ? `Created saved query ${name.trim()}.`
                  : `Created prepared statement ${name.trim()}.`,
                { inlineError: true },
              );
              if (res.ok) {
                setCreateKind(null);
                refreshAthenaGlue();
                void mutate();
              }
              return res;
            }}
          >
            <SpaceBetween size="m">
              <FormField label="Name">
                <Input
                  value={name}
                  placeholder={createKind === "named" ? "Revenue summary" : "orders_by_customer"}
                  onChange={({ detail }) => setName(detail.value)}
                />
              </FormField>
              {createKind === "named" && (
                <FormField label="Database">
                  <Input value={database} onChange={({ detail }) => setDatabase(detail.value)} />
                </FormField>
              )}
              <FormField label="Description - optional">
                <Input value={description} onChange={({ detail }) => setDescription(detail.value)} />
              </FormField>
              <FormField label="SQL">
                <Textarea rows={6} value={sqlText} onChange={({ detail }) => setSqlText(detail.value)} />
              </FormField>
            </SpaceBetween>
          </FormModal>
        )}

        {confirmDelete === "named" && activeNamed && (
          <ConfirmModal
            visible
            title="Delete saved query"
            confirmLabel="Delete"
            onDismiss={() => setConfirmDelete(null)}
            onConfirm={async () => {
              const res = await run(
                () =>
                  api(`/api/athena/saved-queries?kind=named&id=${encodeURIComponent(activeNamed.id)}`, {
                    method: "DELETE",
                  }),
                `Deleted saved query ${activeNamed.name}.`,
              );
              if (res.ok) {
                setSelectedNamed([]);
                setConfirmDelete(null);
                refreshAthenaGlue();
                void mutate();
              }
            }}
          >
            Delete saved query <b>{activeNamed.name}</b>?
          </ConfirmModal>
        )}

        {confirmDelete === "prepared" && activePrepared && (
          <ConfirmModal
            visible
            title="Delete prepared statement"
            confirmLabel="Delete"
            onDismiss={() => setConfirmDelete(null)}
            onConfirm={async () => {
              const res = await run(
                () =>
                  api(
                    `/api/athena/saved-queries?kind=prepared&name=${encodeURIComponent(activePrepared.name)}&workGroup=${encodeURIComponent(activePrepared.workGroup)}`,
                    { method: "DELETE" },
                  ),
                `Deleted prepared statement ${activePrepared.name}.`,
              );
              if (res.ok) {
                setSelectedPrepared([]);
                setConfirmDelete(null);
                refreshAthenaGlue();
                void mutate();
              }
            }}
          >
            Delete prepared statement <b>{activePrepared.name}</b>?
          </ConfirmModal>
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}
