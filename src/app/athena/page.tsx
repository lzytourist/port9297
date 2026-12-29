"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import FormField from "@cloudscape-design/components/form-field";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Textarea from "@cloudscape-design/components/textarea";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import {
  athenaCrumbs,
  AthenaStateBadge,
  copyable,
  formatBytesCompact,
  glueTableHref,
  refreshAthenaGlue,
} from "@/components/athena-glue";
import { api } from "@/lib/api";
import {
  s3ObjectHrefFromUri,
  STARTER_ATHENA_QUERIES,
  type AthenaParsedResult,
  type AthenaQueryExecutionItem,
  type AthenaWorkGroupItem,
} from "@/lib/athena-glue";

interface SchemaResponse {
  workGroups: AthenaWorkGroupItem[];
  catalogs: { name: string; type: string }[];
  databases: { name: string; description?: string }[];
  activeDatabase: string;
  tables: { name: string; tableType: string; columns: { name: string; type: string }[] }[];
}

interface RunQueryResponse {
  execution: AthenaQueryExecutionItem;
  results: AthenaParsedResult | null;
}

function AthenaQueryEditorView() {
  useBreadcrumbs(athenaCrumbs({ text: "Query editor", href: "/athena" }));
  const searchParams = useSearchParams();
  const initialDb = searchParams.get("database") ?? "";
  const initialTable = searchParams.get("table") ?? "";
  const initialQuery =
    searchParams.get("query") ??
    (initialTable ? `SELECT * FROM "${initialTable}" LIMIT 25` : STARTER_ATHENA_QUERIES[0].sql);
  const initialWg = searchParams.get("workGroup") ?? "primary";

  const run = useAction();

  const [workGroup, setWorkGroup] = useState(initialWg);
  const [databaseDraft, setDatabaseDraft] = useState<string>(initialDb);
  const [sql, setSql] = useState(initialQuery);
  const [running, setRunning] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [lastRun, setLastRun] = useState<RunQueryResponse | null>(null);

  // Save query modal
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saveDesc, setSaveDesc] = useState("");

  const schemaUrl = databaseDraft
    ? `/api/athena/schema?database=${encodeURIComponent(databaseDraft)}`
    : "/api/athena/schema";
  const { data: schema, isLoading: loadingSchema, mutate: mutateSchema } = useApi<SchemaResponse>(schemaUrl);

  const activeDb = databaseDraft || schema?.activeDatabase || "default";
  const workGroupOptions = (schema?.workGroups ?? [{ name: "primary" }]).map((w) => ({
    value: w.name,
    label: w.name,
  }));
  const databaseOptions = (schema?.databases ?? [{ name: "default" }]).map((d) => ({
    value: d.name,
    label: d.name,
    description: d.description,
  }));
  const starterOptions = STARTER_ATHENA_QUERIES.map((q) => ({
    value: q.id,
    label: q.label,
    description: `Database: ${q.database}`,
  }));

  const handleSeedDemo = async () => {
    setSeeding(true);
    const res = await run(
      () =>
        api<{ bucket: string; database: string; tables: string[] }>("/api/athena/schema", {
          method: "POST",
          body: JSON.stringify({ kind: "seed-demo" }),
        }),
      (r) => `Seeded S3 bucket ${r.bucket} and Glue database ${r.database} (${r.tables.join(", ")}).`,
    );
    setSeeding(false);
    if (res.ok) {
      setDatabaseDraft(res.value.database);
      setSql(STARTER_ATHENA_QUERIES[0].sql);
      refreshAthenaGlue();
      void mutateSchema();
    }
  };

  const handleRunQuery = async () => {
    if (!sql.trim()) return;
    setRunning(true);
    const res = await run(
      () =>
        api<RunQueryResponse>("/api/athena/queries", {
          method: "POST",
          body: JSON.stringify({
            queryString: sql,
            database: activeDb,
            catalog: "AwsDataCatalog",
            workGroup,
            wait: true,
          }),
        }),
      (r) =>
        r.execution.state === "SUCCEEDED"
          ? `Query succeeded (${r.results?.rows.length ?? 0} row${(r.results?.rows.length ?? 0) === 1 ? "" : "s"}).`
          : `Query finished with state ${r.execution.state}.`,
    );
    setRunning(false);
    if (res.ok) {
      setLastRun(res.value);
      refreshAthenaGlue();
      void mutateSchema();
    }
  };

  const resultColumns = lastRun?.results?.columns ?? [];
  const resultRows = (lastRun?.results?.rows ?? []).map((cells, idx) => ({ idx, cells }));
  const outputHref = s3ObjectHrefFromUri(lastRun?.execution.outputLocation);

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Run interactive SQL queries directly against S3 datasets cataloged in AWS Glue."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh schema" onClick={() => void mutateSchema()} />
              <Button loading={seeding} onClick={() => void handleSeedDemo()}>
                Load sample data lake
              </Button>
              <Button disabled={!sql.trim()} onClick={() => { setSaveName(""); setSaveDesc(""); setSaveOpen(true); }}>
                Save query
              </Button>
              <Button variant="primary" loading={running} disabled={!sql.trim()} onClick={() => void handleRunQuery()}>
                Run
              </Button>
            </SpaceBetween>
          }
        >
          Query editor
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Grid gridDefinition={[{ colspan: { default: 12, l: 4 } }, { colspan: { default: 12, l: 8 } }]}>
          <Container
            header={
              <Header
                variant="h2"
                actions={<ConsoleLink href="/glue/tables">Manage in Glue</ConsoleLink>}
              >
                Data source
              </Header>
            }
          >
            <SpaceBetween size="m">
              <FormField label="Workgroup">
                <Select
                  selectedOption={workGroupOptions.find((o) => o.value === workGroup) ?? { value: workGroup, label: workGroup }}
                  options={workGroupOptions}
                  onChange={({ detail }) => {
                    if (detail.selectedOption.value) setWorkGroup(detail.selectedOption.value);
                  }}
                />
              </FormField>

              <FormField label="Database">
                <Select
                  statusType={loadingSchema ? "loading" : "finished"}
                  selectedOption={databaseOptions.find((o) => o.value === activeDb) ?? { value: activeDb, label: activeDb }}
                  options={databaseOptions}
                  onChange={({ detail }) => {
                    if (detail.selectedOption.value) setDatabaseDraft(detail.selectedOption.value);
                  }}
                />
              </FormField>

              <Table
                variant="embedded"
                loading={loadingSchema}
                items={schema?.tables ?? []}
                header={<Header variant="h3" counter={`(${schema?.tables.length ?? 0})`}>Tables in {activeDb}</Header>}
                empty={
                  <Box textAlign="center" color="inherit" padding="s">
                    <b>No tables in {activeDb}</b>
                    <Box variant="p" color="text-body-secondary">
                      Click <b>Load sample data lake</b> or create an external S3 table in AWS Glue.
                    </Box>
                  </Box>
                }
                columnDefinitions={[
                  {
                    id: "name",
                    header: "Table",
                    cell: (t) => (
                      <SpaceBetween size="xxs">
                        <SpaceBetween direction="horizontal" size="xs">
                          <Button
                            variant="inline-link"
                            onClick={() => setSql(`SELECT * FROM "${t.name}" LIMIT 25`)}
                          >
                            {t.name}
                          </Button>
                          <ConsoleLink href={glueTableHref(activeDb, t.name)}>(schema)</ConsoleLink>
                        </SpaceBetween>
                        <Box variant="small" color="text-body-secondary">
                          {t.columns.map((c) => `${c.name}: ${c.type}`).join(", ") || "No columns"}
                        </Box>
                      </SpaceBetween>
                    ),
                  },
                ]}
              />
            </SpaceBetween>
          </Container>

          <SpaceBetween size="l">
            <Container
              header={
                <Header
                  variant="h2"
                  actions={
                    <Select
                      placeholder="Load starter query"
                      selectedOption={null}
                      options={starterOptions}
                      onChange={({ detail }) => {
                        const found = STARTER_ATHENA_QUERIES.find((q) => q.id === detail.selectedOption.value);
                        if (found) {
                          setDatabaseDraft(found.database);
                          setSql(found.sql);
                        }
                      }}
                    />
                  }
                >
                  SQL query
                </Header>
              }
            >
              <SpaceBetween size="m">
                <Textarea
                  rows={8}
                  value={sql}
                  ariaLabel="SQL query"
                  placeholder="SELECT * FROM orders LIMIT 10"
                  onChange={({ detail }) => setSql(detail.value)}
                />
                <Box variant="small" color="text-body-secondary">
                  Tip: Register external S3 CSV/JSON/Parquet tables in{" "}
                  <ConsoleLink href="/glue/tables">AWS Glue Data Catalog</ConsoleLink> (or click{" "}
                  <b>Load sample data lake</b>), then query them here with SQL (`SELECT`, `GROUP BY`, `JOIN`,{" "}
                  `CREATE DATABASE`, `CREATE VIEW`).
                </Box>
              </SpaceBetween>
            </Container>

            {lastRun && (
              <Container
                header={
                  <Header
                    variant="h2"
                    counter={lastRun.results ? `(${lastRun.results.rows.length} rows)` : undefined}
                  >
                    Query results
                  </Header>
                }
              >
                <SpaceBetween size="m">
                  {lastRun.execution.state === "FAILED" && (
                    <Alert type="error" header="Query failed">
                      {lastRun.execution.stateChangeReason || "The query failed to execute."}
                    </Alert>
                  )}

                  <ColumnLayout columns={4} variant="text-grid">
                    <Field label="Status">
                      <AthenaStateBadge state={lastRun.execution.state} />
                    </Field>
                    <Field label="Run time">{lastRun.execution.totalExecutionTimeMs} ms</Field>
                    <Field label="Data scanned">{formatBytesCompact(lastRun.execution.dataScannedBytes)}</Field>
                    <Field label="Query ID">{copyable(lastRun.execution.id, "Query ID")}</Field>
                  </ColumnLayout>

                  {lastRun.execution.outputLocation && (
                    <Box variant="small" color="text-body-secondary">
                      S3 result file:{" "}
                      {outputHref ? (
                        <ConsoleLink href={outputHref}>{lastRun.execution.outputLocation}</ConsoleLink>
                      ) : (
                        lastRun.execution.outputLocation
                      )}
                    </Box>
                  )}

                  {lastRun.execution.state === "SUCCEEDED" && (
                    resultColumns.length > 0 ? (
                      <Table
                        variant="embedded"
                        items={resultRows}
                        empty={<Box color="text-body-secondary">Query succeeded with 0 rows returned.</Box>}
                        columnDefinitions={resultColumns.map((col, colIdx) => ({
                          id: `${colIdx}-${col.name}`,
                          header: `${col.name} (${col.type})`,
                          cell: (row: { idx: number; cells: (string | null)[] }) =>
                            row.cells[colIdx] ?? <Box color="text-body-secondary" tagOverride="span">NULL</Box>,
                        }))}
                      />
                    ) : (
                      <Alert type="success">Statement executed successfully with no result rows.</Alert>
                    )
                  )}
                </SpaceBetween>
              </Container>
            )}
          </SpaceBetween>
        </Grid>

        {saveOpen && (
          <FormModal
            title="Save query"
            submitLabel="Save query"
            problem={!saveName.trim() ? "Enter a query name." : null}
            onDismiss={() => setSaveOpen(false)}
            onSubmit={async (runModal) => {
              const res = await runModal(
                () =>
                  api("/api/athena/saved-queries", {
                    method: "POST",
                    body: JSON.stringify({
                      kind: "named",
                      name: saveName,
                      description: saveDesc,
                      database: activeDb,
                      workGroup,
                      queryString: sql,
                    }),
                  }),
                `Saved query "${saveName.trim()}" in workgroup ${workGroup}.`,
                { inlineError: true },
              );
              if (res.ok) {
                setSaveOpen(false);
                refreshAthenaGlue();
              }
              return res;
            }}
          >
            <SpaceBetween size="m">
              <FormField label="Query name">
                <Input value={saveName} placeholder="Top customers by spend" onChange={({ detail }) => setSaveName(detail.value)} />
              </FormField>
              <FormField label="Description - optional">
                <Input value={saveDesc} placeholder="Aggregates CSV order totals" onChange={({ detail }) => setSaveDesc(detail.value)} />
              </FormField>
            </SpaceBetween>
          </FormModal>
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}

export default function AthenaQueryEditorPage() {
  return (
    <Suspense fallback={<StatusIndicator type="loading">Loading Athena Query Editor</StatusIndicator>}>
      <AthenaQueryEditorView />
    </Suspense>
  );
}
