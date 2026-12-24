"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { ConsoleLink } from "@/components/ConsoleLink";
import { DeleteTableModal, refreshTable, TableStatus, tableHref } from "@/components/dynamodb";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { capacityModeLabel, sizeLabel, TABLE_CLASSES, type TableSummary } from "@/lib/dynamodb";

export default function TablesPage() {
  useBreadcrumbs([
    { text: "DynamoDB", href: "/dynamodb" },
    { text: "Tables", href: "/dynamodb" },
  ]);
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, error, mutate } = useApi<{ tables: TableSummary[] }>("/api/dynamodb/tables");
  const [deleting, setDeleting] = useState(false);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(data?.tables ?? [], {
    filtering: {
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No tables</b>
            <Box color="inherit">You have no tables in this account in this AWS Region.</Box>
            <Button onClick={() => router.push("/dynamodb/create")}>Create table</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: (
        <Box textAlign="center" color="inherit">
          <b>No matches</b>
        </Box>
      ),
    },
    pagination: { pageSize: 20 },
    sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
    selection: {},
  });
  const selected = collectionProps.selectedItems?.[0];

  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        selectionType="single"
        trackBy="name"
        items={items}
        loading={isLoading}
        loadingText="Loading tables"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.tables.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <ButtonDropdown
                  disabled={!selected}
                  items={[
                    { id: "settings", text: "Update settings" },
                    { id: "explore", text: "Explore items" },
                    { id: "on-demand", text: "Update to on-demand capacity mode", disabled: selected?.billingMode === "PAY_PER_REQUEST" },
                  ]}
                  onItemClick={async ({ detail }) => {
                    if (!selected) return;
                    if (detail.id === "settings") router.push(tableHref(selected.name, "settings"));
                    else if (detail.id === "explore") router.push(`/dynamodb/explore?table=${encodeURIComponent(selected.name)}`);
                    else {
                      const done = await run(
                        () =>
                          api(`/api/dynamodb/tables/${selected.name}/settings`, {
                            method: "PUT",
                            body: JSON.stringify({ setting: "capacity", value: { billingMode: "PAY_PER_REQUEST" } }),
                          }),
                        `The capacity mode of "${selected.name}" is being updated to on-demand.`,
                      );
                      if (done.ok) await refreshTable(selected.name);
                    }
                  }}
                >
                  Actions
                </ButtonDropdown>
                <Button disabled={!selected} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/dynamodb/create")}>
                  Create table
                </Button>
              </SpaceBetween>
            }
          >
            Tables
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find tables by table name" countText={`${filteredItemsCount} match${filteredItemsCount === 1 ? "" : "es"}`} />}
        pagination={<Pagination {...paginationProps} />}
        empty={error ? <Box textAlign="center" color="text-status-error">{error.message}</Box> : collectionProps.empty}
        columnDefinitions={[
          { id: "name", header: "Name", sortingField: "name", cell: (t) => <ConsoleLink href={tableHref(t.name)}>{t.name}</ConsoleLink> },
          { id: "status", header: "Status", cell: (t) => <TableStatus status={t.status} /> },
          { id: "pk", header: "Partition key", cell: (t) => t.partitionKey?.name ?? "-" },
          { id: "sk", header: "Sort key", cell: (t) => t.sortKey?.name ?? "-" },
          { id: "indexes", header: "Indexes", cell: (t) => t.indexes.length },
          { id: "replicas", header: "Replication Regions", cell: (t) => t.replicas.length },
          {
            id: "protection",
            header: "Deletion protection",
            cell: (t) => (t.deletionProtection ? <StatusIndicator type="success">On</StatusIndicator> : <StatusIndicator type="stopped">Off</StatusIndicator>),
          },
          { id: "read", header: "Read capacity mode", cell: (t) => capacityModeLabel(t.billingMode) },
          { id: "write", header: "Write capacity mode", cell: (t) => capacityModeLabel(t.billingMode) },
          { id: "size", header: "Total size", cell: (t) => sizeLabel(t.sizeBytes) },
          { id: "class", header: "Table class", cell: (t) => TABLE_CLASSES.find((c) => c.value === t.tableClass)?.label },
        ]}
      />
      {deleting && selected && (
        <DeleteTableModal
          table={selected.name}
          onDismiss={() => setDeleting(false)}
          onDeleted={() => {
            setDeleting(false);
            actions.setSelectedItems([]);
          }}
        />
      )}
    </>
  );
}
