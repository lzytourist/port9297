"use client";

import { useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import FormField from "@cloudscape-design/components/form-field";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import CodeEditor from "@/components/CodeEditor";
import ConfirmModal from "@/components/ConfirmModal";
import { keyLabel, TableStatus } from "@/components/dynamodb";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import {
  displayValue,
  itemError,
  keyOf,
  SORT_OPERATORS,
  type Item,
  type KeyAttribute,
  type SortOperator,
  type TableSummary,
} from "@/lib/dynamodb";
import { formatBytes, formatDate } from "@/lib/format";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <div>{children}</div>
    </div>
  );
}

export default function TablePage() {
  const { table } = useParams<{ table: string }>();
  const router = useRouter();
  const run = useAction();
  useBreadcrumbs([
    { text: "DynamoDB", href: "/dynamodb" },
    { text: "Tables", href: "/dynamodb" },
    { text: table, href: `/dynamodb/tables/${table}` },
  ]);
  const { data: info, error, isLoading, mutate } = useApi<TableSummary>(`/api/dynamodb/tables/${table}`);
  const [deleting, setDeleting] = useState(false);

  if (isLoading) return <StatusIndicator type="loading">Loading table</StatusIndicator>;
  if (error || !info) return <StatusIndicator type="error">{error?.message ?? "Table not found."}</StatusIndicator>;

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button onClick={() => setDeleting(true)}>Delete table</Button>
          </SpaceBetween>
        }
      >
        {table}
      </Header>
      <Tabs
        tabs={[
          { id: "items", label: "Explore items", content: <ExploreItems table={table} info={info} /> },
          {
            id: "overview",
            label: "Overview",
            content: (
              <Container header={<Header variant="h2">General information</Header>}>
                <ColumnLayout columns={3} variant="text-grid">
                  <SpaceBetween size="l">
                    <Field label="Partition key">{keyLabel(info.partitionKey)}</Field>
                    <Field label="Sort key">{keyLabel(info.sortKey)}</Field>
                    <Field label="Capacity mode">
                      {info.billingMode === "PAY_PER_REQUEST"
                        ? "On-demand"
                        : `Provisioned (${info.readCapacity} read, ${info.writeCapacity} write units)`}
                    </Field>
                  </SpaceBetween>
                  <SpaceBetween size="l">
                    <Field label="Table status">
                      <TableStatus status={info.status} />
                    </Field>
                    <Field label="Creation date">{formatDate(info.createdAt)}</Field>
                    <Field label="Amazon Resource Name (ARN)">
                      <CopyToClipboard variant="inline" textToCopy={info.arn ?? ""} copySuccessText="ARN copied" copyErrorText="Couldn't copy" />
                    </Field>
                  </SpaceBetween>
                  <SpaceBetween size="l">
                    <Field label="Item count">{info.itemCount ?? 0}</Field>
                    <Field label="Table size">{formatBytes(info.sizeBytes ?? 0)}</Field>
                    <Box variant="small" color="text-body-secondary">
                      DynamoDB updates the item count and size only periodically, so they can lag behind.
                    </Box>
                  </SpaceBetween>
                </ColumnLayout>
              </Container>
            ),
          },
          {
            id: "indexes",
            label: "Indexes",
            content: (
              <Table
                header={
                  <Header
                    variant="h2"
                    counter={`(${info.indexes.length})`}
                    description="Secondary indexes let you query by attributes other than the primary key."
                  >
                    Secondary indexes
                  </Header>
                }
                items={info.indexes}
                columnDefinitions={[
                  { id: "name", header: "Name", cell: (i) => i.name },
                  { id: "type", header: "Type", cell: (i) => (i.type === "GSI" ? "Global" : "Local") },
                  { id: "pk", header: "Partition key", cell: (i) => keyLabel(i.partitionKey) },
                  { id: "sk", header: "Sort key", cell: (i) => keyLabel(i.sortKey) },
                  { id: "projection", header: "Projected attributes", cell: (i) => i.projection ?? "-" },
                  { id: "status", header: "Status", cell: (i) => <TableStatus status={i.status} /> },
                ]}
                empty={
                  <Box textAlign="center" color="inherit">
                    No secondary indexes. You can add them with the CLI or the API console.
                  </Box>
                }
              />
            ),
          },
        ]}
      />
      <ConfirmModal
        visible={deleting}
        title={`Delete ${table}`}
        confirmLabel="Delete table"
        confirmPhrase="confirm"
        warning="Deleting a table deletes all of its items and indexes. This can't be undone."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(
            () => api(`/api/dynamodb/tables/${table}`, { method: "DELETE" }),
            `Deleted table "${table}".`,
            { successPath: "/dynamodb" },
          );
          setDeleting(false);
          if (done.ok) {
            await invalidate("/api/dynamodb/tables");
            router.push("/dynamodb");
          }
        }}
      />
    </SpaceBetween>
  );
}

interface Page {
  items: Item[];
  lastKey?: Item;
  scannedCount?: number;
}

interface Request {
  mode: "scan" | "query";
  index: string;
  partitionValue: string;
  sortOperator: SortOperator;
  sortValue: string;
  sortValue2: string;
}

function ExploreItems({ table, info }: { table: string; info: TableSummary }) {
  const run = useAction();
  const [request, setRequest] = useState<Request>({
    mode: "scan",
    index: "",
    partitionValue: "",
    sortOperator: "=",
    sortValue: "",
    sortValue2: "",
  });
  // startKeys[i] is the key that starts page i (undefined for the first page).
  const [startKeys, setStartKeys] = useState<(Item | undefined)[]>([undefined]);
  const [page, setPage] = useState<Page | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [running, setRunning] = useState(false);
  const [selected, setSelected] = useState<Item[]>([]);
  const [editor, setEditor] = useState<{ mode: "create" | "replace"; item?: Item } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const tableKeys: KeyAttribute[] = useMemo(
    () => [info.partitionKey!, ...(info.sortKey ? [info.sortKey] : [])],
    [info.partitionKey, info.sortKey],
  );
  const target = request.index ? info.indexes.find((i) => i.name === request.index) : info;

  async function load(startKey: Item | undefined, pageIndex: number) {
    setRunning(true);
    const result = await run(() =>
      api<Page>(`/api/dynamodb/tables/${table}/items/explore`, {
        method: "POST",
        body: JSON.stringify({ ...request, limit: 50, startKey }),
      }),
    );
    setRunning(false);
    if (!result.ok) return;
    setPage(result.value);
    setSelected([]);
    setStartKeys((keys) => {
      const next = keys.slice(0, pageIndex + 1);
      next[pageIndex + 1] = result.value.lastKey;
      return next;
    });
    setPageIndex(pageIndex);
  }

  // Columns: key attributes first, then every other attribute seen on this page.
  const columns = useMemo(() => {
    const names = new Set<string>(tableKeys.map((k) => k.name));
    for (const item of page?.items ?? []) for (const name of Object.keys(item)) names.add(name);
    return [...names];
  }, [page, tableKeys]);

  const refresh = () => load(startKeys[pageIndex], pageIndex);

  return (
    <SpaceBetween size="l">
      <Container
        header={
          <Header
            variant="h2"
            description="A scan reads every item. A query reads only the items with one partition key value, so it's faster and cheaper."
          >
            Scan or query items
          </Header>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void load(undefined, 0);
          }}
        >
          <SpaceBetween size="m">
            <Grid gridDefinition={[{ colspan: 4 }, { colspan: 8 }]}>
              <SegmentedControl
                label="Operation"
                selectedId={request.mode}
                onChange={({ detail }) => setRequest((r) => ({ ...r, mode: detail.selectedId as "scan" | "query" }))}
                options={[
                  { id: "scan", text: "Scan" },
                  { id: "query", text: "Query" },
                ]}
              />
              <Select
                ariaLabel="Table or index"
                selectedOption={{ value: request.index, label: request.index ? `Index: ${request.index}` : `Table: ${table}` }}
                onChange={({ detail }) => setRequest((r) => ({ ...r, index: detail.selectedOption.value ?? "" }))}
                options={[
                  { value: "", label: `Table: ${table}` },
                  ...info.indexes.map((i) => ({ value: i.name, label: `Index: ${i.name}` })),
                ]}
              />
            </Grid>
            {request.mode === "query" && target?.partitionKey && (
              <ColumnLayout columns={2}>
                <FormField label={`${target.partitionKey.name} (partition key)`}>
                  <Input
                    value={request.partitionValue}
                    placeholder={`Enter ${target.partitionKey.name}`}
                    onChange={({ detail }) => setRequest((r) => ({ ...r, partitionValue: detail.value }))}
                  />
                </FormField>
                {target.sortKey && (
                  <FormField label={`${target.sortKey.name} (sort key) - optional`}>
                    <SpaceBetween size="xs">
                      <Select
                        ariaLabel="Sort key condition"
                        selectedOption={{
                          value: request.sortOperator,
                          label: SORT_OPERATORS.find((o) => o.value === request.sortOperator)?.label,
                        }}
                        onChange={({ detail }) =>
                          setRequest((r) => ({ ...r, sortOperator: detail.selectedOption.value as SortOperator }))
                        }
                        options={SORT_OPERATORS.map((o) => ({ value: o.value, label: o.label }))}
                      />
                      <Input
                        value={request.sortValue}
                        placeholder={`Enter ${target.sortKey.name}`}
                        onChange={({ detail }) => setRequest((r) => ({ ...r, sortValue: detail.value }))}
                      />
                      {request.sortOperator === "between" && (
                        <Input
                          value={request.sortValue2}
                          placeholder="and"
                          onChange={({ detail }) => setRequest((r) => ({ ...r, sortValue2: detail.value }))}
                        />
                      )}
                    </SpaceBetween>
                  </FormField>
                )}
              </ColumnLayout>
            )}
            <Button variant="primary" loading={running}>
              Run
            </Button>
          </SpaceBetween>
        </form>
      </Container>

      <Table
        loading={running && !page}
        items={page?.items ?? []}
        trackBy={(item) => JSON.stringify(keyOf(item, tableKeys))}
        selectionType="multi"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        resizableColumns
        header={
          <Header
            counter={page ? `(${page.items.length}${page.lastKey ? "+" : ""})` : undefined}
            description={
              page
                ? `Page ${pageIndex + 1}${page.scannedCount !== undefined ? ` · ${page.scannedCount} items read` : ""}`
                : "Choose Run to see items."
            }
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" disabled={!page} onClick={refresh} />
                <Button disabled={pageIndex === 0 || running} onClick={() => load(startKeys[pageIndex - 1], pageIndex - 1)}>
                  Previous page
                </Button>
                <Button disabled={!page?.lastKey || running} onClick={() => load(page!.lastKey, pageIndex + 1)}>
                  Next page
                </Button>
                <Button disabled={selected.length !== 1} onClick={() => setEditor({ mode: "replace", item: selected[0] })}>
                  Edit item
                </Button>
                <Button disabled={selected.length === 0} onClick={() => setDeleting(true)}>
                  Delete items
                </Button>
                <Button variant="primary" onClick={() => setEditor({ mode: "create" })}>
                  Create item
                </Button>
              </SpaceBetween>
            }
          >
            Items returned
          </Header>
        }
        columnDefinitions={columns.map((name) => ({
          id: name,
          header: tableKeys.some((k) => k.name === name) ? `${name} (key)` : name,
          cell: (item: Item) => displayValue(item[name]),
        }))}
        empty={
          <Box textAlign="center" color="inherit">
            {page ? "No items found." : "Run a scan or query to see items."}
          </Box>
        }
      />

      {editor && (
        <ItemEditor
          table={table}
          keys={tableKeys}
          mode={editor.mode}
          item={editor.item}
          onDismiss={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            void refresh();
          }}
        />
      )}

      <ConfirmModal
        visible={deleting}
        title="Delete items"
        confirmLabel="Delete"
        confirmPhrase="delete"
        warning="Deleted items can't be recovered."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const keys = selected.map((item) => keyOf(item, tableKeys));
          const done = await run(
            () =>
              api<{ deleted: number }>(`/api/dynamodb/tables/${table}/items`, {
                method: "DELETE",
                body: JSON.stringify({ keys }),
              }),
            (r) => `Deleted ${r.deleted} item${r.deleted === 1 ? "" : "s"}.`,
          );
          setDeleting(false);
          if (done.ok) void refresh();
        }}
      >
        <Box>
          {selected.length} item{selected.length === 1 ? "" : "s"} selected.
        </Box>
      </ConfirmModal>
    </SpaceBetween>
  );
}

function template(keys: KeyAttribute[]): string {
  const item: Record<string, unknown> = {};
  for (const key of keys) item[key.name] = { [key.type]: key.type === "N" ? "1" : key.type === "B" ? "aGVsbG8=" : "" };
  item.description = { S: "Add more attributes like this" };
  return JSON.stringify(item, null, 2);
}

function ItemEditor(props: {
  table: string;
  keys: KeyAttribute[];
  mode: "create" | "replace";
  item?: Item;
  onDismiss: () => void;
  onSaved: () => void;
}) {
  const run = useAction();
  const [text, setText] = useState(props.item ? JSON.stringify(props.item, null, 2) : template(props.keys));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  let problem: string | null;
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
    problem = itemError(parsed, props.keys);
  } catch (e) {
    problem = `Invalid JSON: ${(e as Error).message}`;
  }
  // Editing must keep the key: changing it would create a second item.
  const keyChanged =
    props.mode === "replace" &&
    !problem &&
    JSON.stringify(keyOf(parsed as Item, props.keys)) !== JSON.stringify(keyOf(props.item!, props.keys));

  return (
    <Modal
      visible
      size="large"
      onDismiss={props.onDismiss}
      header={props.mode === "create" ? "Create item" : "Edit item"}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={props.onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={saving}
              disabled={!!problem || keyChanged}
              onClick={async () => {
                setSaving(true);
                const done = await run(
                  () =>
                    api(`/api/dynamodb/tables/${props.table}/items`, {
                      method: "PUT",
                      body: JSON.stringify({ item: parsed, mode: props.mode }),
                    }),
                  props.mode === "create" ? "Created the item." : "Saved the item.",
                  { inlineError: true },
                );
                setSaving(false);
                if (done.ok) props.onSaved();
                else setError(done.error);
              }}
            >
              {props.mode === "create" ? "Create item" : "Save"}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box variant="p">
          Items are written in DynamoDB JSON, the format the CLI and API use: every value names its type, for
          example <code>{'{"S": "text"}'}</code>, <code>{'{"N": "42"}'}</code>, <code>{'{"BOOL": true}'}</code>,{" "}
          <code>{'{"L": [...]}'}</code> or <code>{'{"M": {...}}'}</code>.
        </Box>
        <FormField label="Item" errorText={problem ?? (keyChanged ? "The primary key can't change when editing." : undefined)}>
          <CodeEditor ariaLabel="Item JSON" value={text} onChange={setText} rows={18} />
        </FormField>
        {props.mode === "create" && (
          <Alert type="info">If an item with the same key already exists, creating fails instead of overwriting it.</Alert>
        )}
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}
