"use client";

import { useState } from "react";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Container from "@cloudscape-design/components/container";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import CodeBlock from "@/components/CodeBlock";
import CodeEditor from "@/components/CodeEditor";
import { downloadText } from "@/components/dynamodb-items";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { displayValue, itemsToCsv, itemToPlain, type Item, type TableSummary } from "@/lib/dynamodb";

/** Statements the console offers from a table's menu, written for that table's keys. */
function templates(t: TableSummary) {
  const pk = t.partitionKey!;
  const sample = (type: string) => (type === "N" ? "0" : "'value'");
  const where = [pk, ...(t.sortKey ? [t.sortKey] : [])].map((k) => `"${k.name}" = ${sample(k.type)}`).join(" AND ");
  return {
    scan: `SELECT * FROM "${t.name}"`,
    insert: `INSERT INTO "${t.name}" VALUE {'${pk.name}': ${sample(pk.type)}${t.sortKey ? `, '${t.sortKey.name}': ${sample(t.sortKey.type)}` : ""}}`,
    update: `UPDATE "${t.name}"\nSET attribute = 'value'\nWHERE ${where}`,
    delete: `DELETE FROM "${t.name}"\nWHERE ${where}`,
  };
}

export default function PartiqlPage() {
  useBreadcrumbs([
    { text: "DynamoDB", href: "/dynamodb" },
    { text: "PartiQL editor", href: "/dynamodb/partiql" },
  ]);
  const run = useAction();
  const { data } = useApi<{ tables: TableSummary[] }>("/api/dynamodb/tables");
  const [filter, setFilter] = useState("");
  const [statement, setStatement] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [result, setResult] = useState<{ items: Item[]; nextToken?: string; statement: string } | null>(null);
  const [view, setView] = useState<"table" | "json">("table");

  async function execute(stmt: string, nextToken?: string) {
    setBusy(true);
    const done = await run(() => api<{ items: Item[]; nextToken?: string }>("/api/dynamodb/partiql", { method: "POST", body: JSON.stringify({ statement: stmt, nextToken }) }), undefined, {
      inlineError: true,
    });
    setBusy(false);
    if (!done.ok) {
      setError(done.error);
      setResult(null);
      return;
    }
    setError(null);
    setResult((prev) => ({ statement: stmt, nextToken: done.value.nextToken, items: nextToken && prev ? [...prev.items, ...done.value.items] : done.value.items }));
  }

  const tables = (data?.tables ?? []).filter((t) => t.name.toLowerCase().includes(filter.toLowerCase()));
  const columns = [...new Set((result?.items ?? []).flatMap((i) => Object.keys(i)))];
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="Query and change table data with PartiQL, a SQL-compatible query language.">
        PartiQL editor
      </Header>
      <Grid gridDefinition={[{ colspan: { default: 12, s: 3 } }, { colspan: { default: 12, s: 9 } }]}>
        <Container header={<Header variant="h2">Tables</Header>}>
          <SpaceBetween size="s">
            <TextFilter filteringText={filter} filteringPlaceholder="Find tables" onChange={({ detail }) => setFilter(detail.filteringText)} />
            {tables.map((t) => (
              <ButtonDropdown
                key={t.name}
                variant="normal"
                expandToViewport
                items={[
                  { id: "scan", text: "Scan table" },
                  { id: "insert", text: "Insert item" },
                  { id: "update", text: "Update item" },
                  { id: "delete", text: "Delete item" },
                ]}
                onItemClick={({ detail }) => setStatement(templates(t)[detail.id as keyof ReturnType<typeof templates>])}
              >
                {t.name}
              </ButtonDropdown>
            ))}
            {!tables.length && <Box color="text-body-secondary">No tables</Box>}
          </SpaceBetween>
        </Container>
        <SpaceBetween size="l">
          <Container
            header={
              <Header
                variant="h2"
                actions={
                  <SpaceBetween direction="horizontal" size="xs">
                    <Button onClick={() => setStatement("")}>Clear</Button>
                    <Button variant="primary" loading={busy} disabled={!statement.trim()} onClick={() => execute(statement)}>
                      Run
                    </Button>
                  </SpaceBetween>
                }
              >
                Query 1
              </Header>
            }
          >
            <CodeEditor ariaLabel="PartiQL statement" value={statement} onChange={setStatement} rows={8} />
          </Container>
          <ActionErrorAlert error={error} />
          {result && (
            <SpaceBetween size="s">
              <Alert type="success">Completed · Items returned: {result.items.length}</Alert>
              <Table
                items={result.items}
                header={
                  <Header
                    counter={`(${result.items.length})`}
                    actions={
                      <SpaceBetween direction="horizontal" size="xs">
                        <SegmentedControl
                          selectedId={view}
                          label="Result view"
                          onChange={({ detail }) => setView(detail.selectedId as "table" | "json")}
                          options={[
                            { id: "table", text: "Table view" },
                            { id: "json", text: "JSON view" },
                          ]}
                        />
                        <Button disabled={!result.items.length} onClick={() => downloadText("partiql-results.csv", itemsToCsv(result.items, []))}>
                          Download results to CSV
                        </Button>
                      </SpaceBetween>
                    }
                  >
                    Items returned
                  </Header>
                }
                columnDefinitions={
                  view === "table"
                    ? columns.map((c) => ({ id: c, header: c, cell: (i: Item) => displayValue(i[c]) }))
                    : [{ id: "json", header: "Item", cell: (i: Item) => <CodeBlock label="Item" code={JSON.stringify(itemToPlain(i), null, 2)} /> }]
                }
                footer={
                  result.nextToken ? (
                    <Box textAlign="center">
                      <Button loading={busy} onClick={() => execute(result.statement, result.nextToken)}>
                        Retrieve next page
                      </Button>
                    </Box>
                  ) : undefined
                }
                empty={<Box textAlign="center" color="inherit">The statement did not return any items.</Box>}
              />
            </SpaceBetween>
          )}
        </SpaceBetween>
      </Grid>
    </SpaceBetween>
  );
}
