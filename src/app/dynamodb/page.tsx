"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import Link from "@cloudscape-design/components/link";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { keyLabel, TableStatus } from "@/components/dynamodb";
import type { TableSummary } from "@/lib/dynamodb";

export default function TablesPage() {
  useBreadcrumbs([
    { text: "DynamoDB", href: "/dynamodb" },
    { text: "Tables", href: "/dynamodb" },
  ]);
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ tables: TableSummary[] }>("/api/dynamodb/tables");
  const [deleting, setDeleting] = useState(false);

  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(
    data?.tables ?? [],
    {
      filtering: {
        empty: (
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No tables</b>
              <Box variant="p" color="inherit">
                A table stores items, each identified by its primary key.
              </Box>
              <Button onClick={() => router.push("/dynamodb/create")}>Create table</Button>
            </SpaceBetween>
          </Box>
        ),
        noMatch: (
          <Box textAlign="center" color="inherit">
            <b>No tables match the filter.</b>
          </Box>
        ),
      },
      pagination: { pageSize: 20 },
      sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
      selection: {},
    },
  );
  const selected = collectionProps.selectedItems?.[0];
  const open = (name: string) => `/dynamodb/tables/${name}`;

  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        loading={isLoading}
        loadingText="Loading tables"
        items={items}
        trackBy="name"
        selectionType="single"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.tables.length})` : undefined}
            description="Tables store your data as items with a primary key."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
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
        filter={
          <TextFilter {...filterProps} filteringPlaceholder="Find tables by name" countText={`${filteredItemsCount} matches`} />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "name",
            header: "Name",
            sortingField: "name",
            cell: (t) => (
              <Link
                href={open(t.name)}
                onFollow={(e) => {
                  e.preventDefault();
                  router.push(open(t.name));
                }}
              >
                {t.name}
              </Link>
            ),
          },
          { id: "status", header: "Status", cell: (t) => <TableStatus status={t.status} /> },
          { id: "pk", header: "Partition key", cell: (t) => keyLabel(t.partitionKey) },
          { id: "sk", header: "Sort key", cell: (t) => keyLabel(t.sortKey) },
          { id: "indexes", header: "Indexes", cell: (t) => t.indexes.length },
          {
            id: "capacity",
            header: "Capacity mode",
            cell: (t) => (t.billingMode === "PAY_PER_REQUEST" ? "On-demand" : `Provisioned (${t.readCapacity} RCU, ${t.writeCapacity} WCU)`),
          },
        ]}
      />
      <ConfirmModal
        visible={deleting && !!selected}
        title="Delete table"
        confirmLabel="Delete table"
        confirmPhrase="confirm"
        warning="Deleting a table deletes all of its items and indexes. This can't be undone."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const name = selected!.name;
          await run(() => api(`/api/dynamodb/tables/${name}`, { method: "DELETE" }), `Deleted table "${name}".`);
          setDeleting(false);
          actions.setSelectedItems([]);
          await mutate();
        }}
      >
        <Box>
          Delete <b>{selected?.name}</b>?
        </Box>
      </ConfirmModal>
    </>
  );
}
