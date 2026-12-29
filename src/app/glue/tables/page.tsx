"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import AttributeEditor from "@cloudscape-design/components/attribute-editor";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import {
  athenaEditorHref,
  glueCrumbs,
  glueTableHref,
  refreshAthenaGlue,
} from "@/components/athena-glue";
import { api } from "@/lib/api";
import {
  GLUE_COLUMN_TYPES,
  GLUE_TABLE_FORMATS,
  glueTableFormError,
  s3ObjectHrefFromUri,
  type GlueColumnDef,
  type GlueTableFormat,
  type GlueTableItem,
  type TagPair,
} from "@/lib/athena-glue";
import { s3TagsError } from "@/lib/s3";

interface TableOptions {
  databases: { name: string }[];
  buckets: { name: string }[];
}

const COL_TYPE_OPTIONS = GLUE_COLUMN_TYPES.map((t) => ({ value: t, label: t }));

function GlueTablesView() {
  useBreadcrumbs(glueCrumbs({ text: "Tables", href: "/glue/tables" }));
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialDbFilter = searchParams.get("database") ?? "";
  const run = useAction();

  const [dbFilter, setDbFilter] = useState(initialDbFilter);
  const url = dbFilter ? `/api/glue/tables?database=${encodeURIComponent(dbFilter)}` : "/api/glue/tables";
  const { data: tables = [], isLoading, mutate } = useApi<GlueTableItem[]>(url);
  const { data: opts } = useApi<TableOptions>("/api/glue/tables?options=1");

  const [selected, setSelected] = useState<GlueTableItem[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Create table form state
  const [databaseName, setDatabaseName] = useState("default");
  const [tableName, setTableName] = useState("");
  const [format, setFormat] = useState<GlueTableFormat>("csv");
  const [delimiter, setDelimiter] = useState(",");
  const [location, setLocation] = useState("");
  const [columns, setColumns] = useState<GlueColumnDef[]>([
    { name: "id", type: "int" },
    { name: "name", type: "string" },
  ]);
  const [partitionKeys, setPartitionKeys] = useState<GlueColumnDef[]>([]);
  const [tags, setTags] = useState<TagPair[]>([]);

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(tables, {
    filtering: {
      filteringFunction: (t, q) =>
        t.name.toLowerCase().includes(q.toLowerCase()) ||
        t.databaseName.toLowerCase().includes(q.toLowerCase()) ||
        t.location.toLowerCase().includes(q.toLowerCase()),
    },
    pagination: { pageSize: 20 },
  });

  const active = selected[0];
  const dbFilterOptions = [
    { value: "", label: "All databases" },
    ...(opts?.databases ?? []).map((d) => ({ value: d.name, label: d.name })),
  ];
  const dbSelectOptions = (opts?.databases ?? [{ name: "default" }]).map((d) => ({
    value: d.name,
    label: d.name,
  }));
  const bucketOptions = (opts?.buckets ?? []).map((b) => ({
    value: `s3://${b.name}/`,
    label: `s3://${b.name}/`,
  }));

  const openCreate = () => {
    setDatabaseName(dbFilter || opts?.databases[0]?.name || "default");
    setTableName("");
    setFormat("csv");
    setDelimiter(",");
    setLocation(opts?.buckets[0] ? `s3://${opts.buckets[0].name}/data/` : "");
    setColumns([
      { name: "id", type: "int" },
      { name: "name", type: "string" },
    ]);
    setPartitionKeys([]);
    setTags([]);
    setCreateOpen(true);
  };

  const problem = glueTableFormError({ databaseName, name: tableName, location, columns }) ?? s3TagsError(tags, 50);

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        loading={isLoading}
        items={items}
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        trackBy={(item) => `${item.databaseName}.${item.name}`}
        header={
          <Header
            variant="h1"
            counter={`(${tables.length})`}
            description="External S3 table definitions queried directly by Amazon Athena."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Select
                  selectedOption={dbFilterOptions.find((o) => o.value === dbFilter) ?? dbFilterOptions[0]}
                  options={dbFilterOptions}
                  onChange={({ detail }) => {
                    setDbFilter(detail.selectedOption.value ?? "");
                    setSelected([]);
                  }}
                />
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button
                  disabled={!active}
                  onClick={() => {
                    if (active) {
                      router.push(athenaEditorHref({ database: active.databaseName, table: active.name }));
                    }
                  }}
                >
                  Query in Athena
                </Button>
                <Button disabled={!active} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={openCreate}>
                  Add table
                </Button>
              </SpaceBetween>
            }
          >
            Tables
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find tables by name, database, or S3 location"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        empty={
          <Box textAlign="center" color="inherit" padding="l">
            <b>No tables</b>
            <Box variant="p" color="text-body-secondary">
              Register an S3 CSV, JSON, TSV, or Parquet dataset as a Glue Data Catalog table.
            </Box>
            <Button onClick={openCreate}>Add table</Button>
          </Box>
        }
        columnDefinitions={[
          {
            id: "name",
            header: "Table name",
            cell: (t) => <ConsoleLink href={glueTableHref(t.databaseName, t.name)}>{t.name}</ConsoleLink>,
          },
          { id: "db", header: "Database", cell: (t) => t.databaseName },
          { id: "format", header: "Format", cell: (t) => t.classification.toUpperCase() },
          {
            id: "location",
            header: "Location",
            cell: (t) =>
              t.location && s3ObjectHrefFromUri(t.location) ? (
                <ConsoleLink href={s3ObjectHrefFromUri(t.location)!}>{t.location}</ConsoleLink>
              ) : (
                t.location || "-"
              ),
          },
          { id: "cols", header: "Columns", cell: (t) => t.columns.length },
          { id: "parts", header: "Partition keys", cell: (t) => t.partitionKeys.length },
        ]}
      />

      {createOpen && (
        <FormModal
          title="Add Glue Data Catalog table"
          submitLabel="Create table"
          size="large"
          problem={problem}
          onDismiss={() => setCreateOpen(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/glue/tables", {
                  method: "POST",
                  body: JSON.stringify({
                    kind: "create",
                    databaseName,
                    name: tableName,
                    format,
                    delimiter,
                    location,
                    columns,
                    partitionKeys,
                    tags,
                  }),
                }),
              `Created Glue table ${databaseName}.${tableName.trim()}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setCreateOpen(false);
              refreshAthenaGlue();
              void mutate();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <ColumnLayout columns={2}>
              <FormField label="Database">
                <Select
                  selectedOption={dbSelectOptions.find((o) => o.value === databaseName) ?? { value: databaseName, label: databaseName }}
                  options={dbSelectOptions}
                  onChange={({ detail }) => {
                    if (detail.selectedOption.value) setDatabaseName(detail.selectedOption.value);
                  }}
                />
              </FormField>
              <FormField label="Table name">
                <Input value={tableName} placeholder="orders" onChange={({ detail }) => setTableName(detail.value)} />
              </FormField>
            </ColumnLayout>

            <ColumnLayout columns={format === "csv" ? 2 : 1}>
              <FormField label="Data format (SerDe preset)">
                <Select
                  selectedOption={GLUE_TABLE_FORMATS.find((f) => f.value === format) ?? GLUE_TABLE_FORMATS[0]}
                  options={GLUE_TABLE_FORMATS}
                  onChange={({ detail }) => {
                    if (detail.selectedOption.value) setFormat(detail.selectedOption.value as GlueTableFormat);
                  }}
                />
              </FormField>
              {format === "csv" && (
                <FormField label="Field delimiter">
                  <Input value={delimiter} onChange={({ detail }) => setDelimiter(detail.value)} />
                </FormField>
              )}
            </ColumnLayout>

            <FormField label="S3 data location" description="S3 prefix folder holding your data files.">
              <SpaceBetween size="xs">
                <Input
                  value={location}
                  placeholder="s3://my-bucket/orders/"
                  onChange={({ detail }) => setLocation(detail.value)}
                />
                {bucketOptions.length > 0 && (
                  <Select
                    placeholder="Start from an existing S3 bucket"
                    selectedOption={null}
                    options={bucketOptions}
                    onChange={({ detail }) => {
                      if (detail.selectedOption.value) setLocation(detail.selectedOption.value);
                    }}
                  />
                )}
              </SpaceBetween>
            </FormField>

            <FormField label="Columns">
              <AttributeEditor
                items={columns}
                addButtonText="Add column"
                removeButtonText="Remove"
                onAddButtonClick={() => setColumns([...columns, { name: "", type: "string" }])}
                onRemoveButtonClick={({ detail }) =>
                  setColumns(columns.filter((_, idx) => idx !== detail.itemIndex))
                }
                empty="No columns."
                definition={[
                  {
                    label: "Column name",
                    control: (item, idx) => (
                      <Input
                        value={item.name}
                        placeholder="column_name"
                        onChange={({ detail }) =>
                          setColumns(columns.map((c, i) => (i === idx ? { ...c, name: detail.value } : c)))
                        }
                      />
                    ),
                  },
                  {
                    label: "Data type",
                    control: (item, idx) => (
                      <Select
                        selectedOption={
                          COL_TYPE_OPTIONS.find((o) => o.value === item.type) ?? { value: item.type, label: item.type }
                        }
                        options={COL_TYPE_OPTIONS}
                        onChange={({ detail }) =>
                          setColumns(
                            columns.map((c, i) => (i === idx ? { ...c, type: detail.selectedOption.value ?? "string" } : c)),
                          )
                        }
                      />
                    ),
                  },
                ]}
              />
            </FormField>

            <FormField label="Partition keys - optional" description="Add partition keys if you plan to register S3 partitions.">
              <AttributeEditor
                items={partitionKeys}
                addButtonText="Add partition key"
                removeButtonText="Remove"
                onAddButtonClick={() => setPartitionKeys([...partitionKeys, { name: "dt", type: "string" }])}
                onRemoveButtonClick={({ detail }) =>
                  setPartitionKeys(partitionKeys.filter((_, idx) => idx !== detail.itemIndex))
                }
                empty="Not partitioned."
                definition={[
                  {
                    label: "Key name",
                    control: (item, idx) => (
                      <Input
                        value={item.name}
                        placeholder="dt"
                        onChange={({ detail }) =>
                          setPartitionKeys(partitionKeys.map((p, i) => (i === idx ? { ...p, name: detail.value } : p)))
                        }
                      />
                    ),
                  },
                  {
                    label: "Data type",
                    control: (item, idx) => (
                      <Select
                        selectedOption={
                          COL_TYPE_OPTIONS.find((o) => o.value === item.type) ?? { value: item.type, label: item.type }
                        }
                        options={COL_TYPE_OPTIONS}
                        onChange={({ detail }) =>
                          setPartitionKeys(
                            partitionKeys.map((p, i) =>
                              i === idx ? { ...p, type: detail.selectedOption.value ?? "string" } : p,
                            ),
                          )
                        }
                      />
                    ),
                  },
                ]}
              />
            </FormField>

            <FormField label="Tags - optional">
              <S3TagsEditor tags={tags} onChange={setTags} max={50} />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      {confirmDelete && active && (
        <ConfirmModal
          visible
          title="Delete table"
          confirmLabel="Delete"
          onDismiss={() => setConfirmDelete(false)}
          onConfirm={async () => {
            const res = await run(
              () =>
                api(
                  `/api/glue/tables?database=${encodeURIComponent(active.databaseName)}&name=${encodeURIComponent(active.name)}`,
                  { method: "DELETE" },
                ),
              `Deleted table ${active.databaseName}.${active.name}.`,
            );
            if (res.ok) {
              setSelected([]);
              setConfirmDelete(false);
              refreshAthenaGlue();
              void mutate();
            }
          }}
        >
          Delete Glue table <b>{active.databaseName}.{active.name}</b>?
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

export default function GlueTablesPage() {
  return (
    <Suspense fallback={<StatusIndicator type="loading">Loading Glue tables</StatusIndicator>}>
      <GlueTablesView />
    </Suspense>
  );
}
