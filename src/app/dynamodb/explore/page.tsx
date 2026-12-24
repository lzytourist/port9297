"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Link from "@cloudscape-design/components/link";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import Tiles from "@cloudscape-design/components/tiles";
import ConfirmModal from "@/components/ConfirmModal";
import { keyLabel, refreshTable, useTable } from "@/components/dynamodb";
import { downloadText } from "@/components/dynamodb-items";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import {
  displayValue,
  FILTER_CONDITIONS,
  FILTER_TYPES,
  filterError,
  filterNeedsValue,
  itemsToCsv,
  keyOf,
  SORT_OPERATORS,
  type Filter,
  type Item,
  type KeyAttribute,
  type SortOperator,
  type TableSummary,
} from "@/lib/dynamodb";

export default function ExplorePage() {
  return (
    <Suspense>
      <Explore />
    </Suspense>
  );
}

function Explore() {
  const table = useSearchParams().get("table");
  const router = useRouter();
  useBreadcrumbs([
    { text: "DynamoDB", href: "/dynamodb" },
    { text: "Explore items", href: "/dynamodb/explore" },
    ...(table ? [{ text: table, href: `/dynamodb/explore?table=${encodeURIComponent(table)}` }] : []),
  ]);
  return (
    <Grid gridDefinition={[{ colspan: { default: 12, s: 3 } }, { colspan: { default: 12, s: 9 } }]}>
      <TablesPanel selected={table} onSelect={(t) => router.push(`/dynamodb/explore?table=${encodeURIComponent(t)}`)} />
      {table ? (
        <TableItems key={table} name={table} />
      ) : (
        <Container>
          <Box textAlign="center" color="inherit" padding="l">
            Choose a table to explore its items.
          </Box>
        </Container>
      )}
    </Grid>
  );
}

function TablesPanel({ selected, onSelect }: { selected: string | null; onSelect: (t: string) => void }) {
  const { data, isLoading } = useApi<{ tables: TableSummary[] }>("/api/dynamodb/tables");
  const [filter, setFilter] = useState("");
  const tables = (data?.tables ?? []).filter((t) => t.name.toLowerCase().includes(filter.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Container header={<Header variant="h2" counter={data ? `(${data.tables.length})` : undefined}>Tables</Header>}>
      <SpaceBetween size="s">
        <TextFilter filteringText={filter} filteringPlaceholder="Find tables by table name" onChange={({ detail }) => setFilter(detail.filteringText)} />
        {isLoading ? (
          <StatusIndicator type="loading">Loading tables</StatusIndicator>
        ) : tables.length ? (
          <RadioGroup value={selected} onChange={({ detail }) => onSelect(detail.value)} items={tables.map((t) => ({ value: t.name, label: t.name }))} ariaLabel="Tables" />
        ) : (
          <Box color="text-body-secondary">No tables</Box>
        )}
      </SpaceBetween>
    </Container>
  );
}

interface Request {
  mode: "scan" | "query";
  index: string;
  partitionValue: string;
  sortOperator: SortOperator;
  sortValue: string;
  sortValue2: string;
  descending: boolean;
  filters: Filter[];
}

const newRequest = (): Request => ({ mode: "scan", index: "", partitionValue: "", sortOperator: "=", sortValue: "", sortValue2: "", descending: false, filters: [] });

interface Page {
  items: Item[];
  lastKey?: Item;
  count: number;
  scannedCount: number;
}

const PAGE_SIZE = 50;

function TableItems({ name }: { name: string }) {
  const router = useRouter();
  const run = useAction();
  const { data: table, error: tableError } = useTable(name);
  const [request, setRequest] = useState(newRequest);
  // The request the shown results came from, and the start key of each page.
  const [ran, setRan] = useState<Request | null>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [selected, setSelected] = useState<Item[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [touched, setTouched] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [started, setStarted] = useState(false);

  const load = useCallback(async (req: Request, startKey?: Item, append = false) => {
    setRunning(true);
    const done = await run(
      () =>
        api<Page>(`/api/dynamodb/tables/${name}/items/explore`, {
          method: "POST",
          body: JSON.stringify({
            mode: req.mode,
            index: req.index || undefined,
            partitionValue: req.partitionValue,
            sortOperator: req.sortValue ? req.sortOperator : undefined,
            sortValue: req.sortValue,
            sortValue2: req.sortValue2,
            ascending: !req.descending,
            filters: req.filters,
            limit: PAGE_SIZE,
            startKey,
          }),
        }),
      undefined,
      { inlineError: true },
    );
    setRunning(false);
    if (!done.ok) {
      setError(done.error);
      return;
    }
    setError(null);
    setRan(req);
    setPages((pages) => (append ? [...pages, done.value] : [done.value]));
    if (!append) setSelected([]);
  }, [name, run]);

  // Show the first page of a scan when the table opens, as the console does.
  useEffect(() => {
    if (started || !table) return;
    const id = setTimeout(() => {
      setStarted(true);
      void load(newRequest());
    });
    return () => clearTimeout(id);
  }, [started, table, load]);

  if (tableError) return <Alert type="error" header="Couldn't load the table">{tableError.message}</Alert>;
  if (!table) return <StatusIndicator type="loading">Loading table</StatusIndicator>;
  const target = request.index ? table.indexes.find((i) => i.name === request.index) : table;
  const keys = [table.partitionKey!, ...(table.sortKey ? [table.sortKey] : [])];
  const problem =
    (request.mode === "query" && !request.partitionValue ? `Enter a value for the partition key ${target?.partitionKey?.name}.` : null) ??
    (request.mode === "query" && request.sortOperator === "between" && request.sortValue && !request.sortValue2 ? "Enter both values for Between." : null) ??
    request.filters.map(filterError).find(Boolean) ??
    null;

  const reload = () => load(ran ?? newRequest());

  const items = pages.flatMap((p) => p.items);
  const last = pages[pages.length - 1];
  const scanned = pages.reduce((n, p) => n + p.scannedCount, 0);
  const columns = columnsFor(items, ran?.index ? (table.indexes.find((i) => i.name === ran.index) ?? table) : table, keys);
  const keyParam = (item: Item) => encodeURIComponent(JSON.stringify(keyOf(item, keys)));

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <Button iconName="refresh" ariaLabel="Refresh" onClick={reload}>
            {null}
          </Button>
        }
        description={`Partition key: ${keyLabel(table.partitionKey)}${table.sortKey ? ` · Sort key: ${keyLabel(table.sortKey)}` : ""}`}
      >
        {name}
      </Header>
      <Container>
        <ExpandableSection headerText="Scan or query items" defaultExpanded variant="footer">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setTouched(true);
              if (!problem) void load(request);
            }}
          >
            <Form
              errorText={touched ? problem : undefined}
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Button
                    formAction="none"
                    onClick={() => {
                      setRequest(newRequest());
                      setTouched(false);
                    }}
                  >
                    Reset
                  </Button>
                  <Button variant="primary" loading={running}>
                    Run
                  </Button>
                </SpaceBetween>
              }
            >
              <SpaceBetween size="l">
                <Tiles
                  value={request.mode}
                  onChange={({ detail }) => setRequest({ ...request, mode: detail.value as "scan" | "query" })}
                  columns={2}
                  items={[
                    { value: "scan", label: "Scan", description: "Read every item in the table or index." },
                    { value: "query", label: "Query", description: "Read the items with one partition key value." },
                  ]}
                />
                <FormField label="Select a table or index">
                  <Select
                    selectedOption={{ value: request.index, label: request.index ? `Index - ${request.index}` : `Table - ${name}` }}
                    options={[{ value: "", label: `Table - ${name}` }, ...table.indexes.map((i) => ({ value: i.name, label: `Index - ${i.name}`, description: i.type === "GSI" ? "Global secondary index" : "Local secondary index" }))]}
                    onChange={({ detail }) => setRequest({ ...request, index: detail.selectedOption.value!, sortValue: "", sortValue2: "" })}
                  />
                </FormField>
                {request.mode === "query" && target && (
                  <SpaceBetween size="l">
                    <FormField label={`${target.partitionKey?.name} (Partition key)`}>
                      <Input value={request.partitionValue} placeholder="Enter partition key value" onChange={({ detail }) => setRequest({ ...request, partitionValue: detail.value })} />
                    </FormField>
                    {target.sortKey && (
                      <FormField label={`${target.sortKey.name} (Sort key)`}>
                        <Grid gridDefinition={[{ colspan: 4 }, { colspan: 4 }, { colspan: 4 }]}>
                          <Select
                            ariaLabel="Sort key condition"
                            selectedOption={{ value: request.sortOperator, label: SORT_OPERATORS.find((o) => o.value === request.sortOperator)!.label }}
                            options={SORT_OPERATORS.map((o) => ({ value: o.value, label: o.label }))}
                            onChange={({ detail }) => setRequest({ ...request, sortOperator: detail.selectedOption.value as SortOperator })}
                          />
                          <Input value={request.sortValue} ariaLabel="Sort key value" placeholder="Enter sort key value" onChange={({ detail }) => setRequest({ ...request, sortValue: detail.value })} />
                          {request.sortOperator === "between" ? (
                            <Input value={request.sortValue2} ariaLabel="Second sort key value" placeholder="And" onChange={({ detail }) => setRequest({ ...request, sortValue2: detail.value })} />
                          ) : (
                            <span />
                          )}
                        </Grid>
                      </FormField>
                    )}
                    <Checkbox checked={request.descending} onChange={({ detail }) => setRequest({ ...request, descending: detail.checked })}>
                      Sort descending
                    </Checkbox>
                  </SpaceBetween>
                )}
                <FiltersEditor filters={request.filters} onChange={(filters) => setRequest({ ...request, filters })} />
              </SpaceBetween>
            </Form>
          </form>
        </ExpandableSection>
      </Container>
      {ran && !running && (
        <Alert type="success">
          Completed · Items returned: {items.length} · Items scanned: {scanned}
          {scanned ? ` · Efficiency: ${Math.round((items.length / scanned) * 100)}%` : ""}
        </Alert>
      )}
      <ActionErrorAlert error={error} />
      <Table
        loading={running && !pages.length}
        items={items}
        trackBy={(item) => JSON.stringify(keyOf(item, keys))}
        selectionType="multi"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        resizableColumns
        wrapLines={false}
        header={
          <Header
            counter={`(${items.length})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <ButtonDropdown
                  items={[
                    { id: "edit", text: "Edit item", disabled: selected.length !== 1 },
                    { id: "duplicate", text: "Duplicate item", disabled: selected.length !== 1 },
                    { id: "delete", text: "Delete items", disabled: !selected.length },
                    { id: "csv-selected", text: "Download selected items to CSV", disabled: !selected.length },
                    { id: "csv", text: "Download results to CSV", disabled: !items.length },
                  ]}
                  onItemClick={({ detail }) => {
                    if (detail.id === "edit") router.push(`/dynamodb/tables/${name}/edit-item?key=${keyParam(selected[0])}`);
                    else if (detail.id === "duplicate") router.push(`/dynamodb/tables/${name}/create-item?from=${keyParam(selected[0])}`);
                    else if (detail.id === "delete") setDeleting(true);
                    else downloadText(`${name}-results.csv`, itemsToCsv(detail.id === "csv" ? items : selected, keys));
                  }}
                >
                  Actions
                </ButtonDropdown>
                <Button variant="primary" onClick={() => router.push(`/dynamodb/tables/${name}/create-item`)}>
                  Create item
                </Button>
              </SpaceBetween>
            }
          >
            Items returned
          </Header>
        }
        columnDefinitions={columns.map((c, i) => ({
          id: c,
          header: c,
          width: 200,
          minWidth: 120,
          cell: (item: Item) =>
            i === 0 && !ran?.index ? (
              <Link href={`/dynamodb/tables/${name}/edit-item?key=${keyParam(item)}`} onFollow={(e) => { e.preventDefault(); router.push(`/dynamodb/tables/${name}/edit-item?key=${keyParam(item)}`); }}>
                {displayValue(item[c])}
              </Link>
            ) : (
              displayValue(item[c])
            ),
        }))}
        footer={
          last?.lastKey ? (
            <Box textAlign="center">
              <Button loading={running} onClick={() => ran && load(ran, last.lastKey, true)}>
                Retrieve next page
              </Button>
            </Box>
          ) : undefined
        }
        empty={<Box textAlign="center" color="inherit">The query did not return any results.</Box>}
      />
      <ConfirmModal
        visible={deleting}
        title={`Delete ${selected.length} item${selected.length === 1 ? "" : "s"}?`}
        confirmLabel="Delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(
            () => api(`/api/dynamodb/tables/${name}/items`, { method: "DELETE", body: JSON.stringify({ keys: selected.map((i) => keyOf(i, keys)) }) }),
            `${selected.length} item${selected.length === 1 ? " was" : "s were"} deleted.`,
          );
          if (done.ok) {
            setDeleting(false);
            await refreshTable(name);
            await load(ran ?? newRequest());
          }
        }}
      >
        <Box>The selected items will be permanently deleted. You can&apos;t undo this action.</Box>
      </ConfirmModal>
    </SpaceBetween>
  );
}

/** Columns: the table's (or index's) key attributes first, then every other attribute seen, in order. */
function columnsFor(items: Item[], target: { partitionKey?: KeyAttribute; sortKey?: KeyAttribute }, tableKeys: KeyAttribute[]): string[] {
  const columns = [target.partitionKey?.name, target.sortKey?.name, ...tableKeys.map((k) => k.name)].filter((x): x is string => Boolean(x));
  const unique = [...new Set(columns)];
  for (const item of items) for (const k of Object.keys(item)) if (!unique.includes(k)) unique.push(k);
  return unique;
}

function FiltersEditor({ filters, onChange }: { filters: Filter[]; onChange: (f: Filter[]) => void }) {
  const set = (i: number, f: Filter) => onChange(filters.map((x, j) => (j === i ? f : x)));
  return (
    <ExpandableSection headerText={`Filters - optional${filters.length ? ` (${filters.length})` : ""}`} defaultExpanded={filters.length > 0}>
      <SpaceBetween size="s">
        {filters.map((f, i) => (
          <Grid key={i} gridDefinition={[{ colspan: 3 }, { colspan: 2 }, { colspan: 3 }, { colspan: 3 }, { colspan: 1 }]}>
            <FormField label={i === 0 ? "Attribute name" : undefined}>
              <Input value={f.attribute} ariaLabel="Filter attribute name" placeholder="Enter attribute name" onChange={({ detail }) => set(i, { ...f, attribute: detail.value })} />
            </FormField>
            <FormField label={i === 0 ? "Type" : undefined}>
              <Select
                ariaLabel="Filter type"
                selectedOption={FILTER_TYPES.find((t) => t.value === f.type)!}
                options={FILTER_TYPES}
                onChange={({ detail }) => set(i, { ...f, type: detail.selectedOption.value as Filter["type"] })}
              />
            </FormField>
            <FormField label={i === 0 ? "Condition" : undefined}>
              <Select
                ariaLabel="Filter condition"
                selectedOption={FILTER_CONDITIONS.find((c) => c.value === f.condition)!}
                options={FILTER_CONDITIONS}
                onChange={({ detail }) => set(i, { ...f, condition: detail.selectedOption.value as Filter["condition"] })}
              />
            </FormField>
            <FormField label={i === 0 ? "Value" : undefined}>
              {filterNeedsValue(f.condition) && f.type !== "NULL" ? (
                <SpaceBetween size="xxs">
                  <Input value={f.value} ariaLabel="Filter value" placeholder={f.type === "BOOL" ? "true or false" : "Enter attribute value"} onChange={({ detail }) => set(i, { ...f, value: detail.value })} />
                  {f.condition === "between" && <Input value={f.value2 ?? ""} ariaLabel="Second filter value" placeholder="And" onChange={({ detail }) => set(i, { ...f, value2: detail.value })} />}
                </SpaceBetween>
              ) : (
                <span />
              )}
            </FormField>
            <Box padding={{ top: i === 0 ? "l" : "n" }}>
              <Button formAction="none" iconName="remove" variant="icon" ariaLabel="Remove filter" onClick={() => onChange(filters.filter((_, j) => j !== i))} />
            </Box>
          </Grid>
        ))}
        <Button formAction="none" onClick={() => onChange([...filters, { attribute: "", type: "S", condition: "=", value: "" }])}>
          Add filter
        </Button>
      </SpaceBetween>
    </ExpandableSection>
  );
}
