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
import { formatBytes, formatDate } from "@/lib/format";
import { runtimeLabel, type FunctionSummary } from "@/lib/lambda";

export default function FunctionsPage() {
  useBreadcrumbs([
    { text: "Lambda", href: "/lambda" },
    { text: "Functions", href: "/lambda" },
  ]);
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ functions: FunctionSummary[] }>("/api/lambda/functions");
  const [deleting, setDeleting] = useState(false);

  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(
    data?.functions ?? [],
    {
      filtering: {
        empty: (
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No functions</b>
              <Box variant="p" color="inherit">
                A Lambda function runs your code when it is invoked, without a server to manage.
              </Box>
              <Button onClick={() => router.push("/lambda/create")}>Create function</Button>
            </SpaceBetween>
          </Box>
        ),
        noMatch: (
          <Box textAlign="center" color="inherit">
            <b>No functions match the filter.</b>
          </Box>
        ),
      },
      pagination: { pageSize: 20 },
      sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
      selection: {},
    },
  );
  const selected = collectionProps.selectedItems?.[0];
  const open = (name: string) => `/lambda/functions/${name}`;

  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        loading={isLoading}
        loadingText="Loading functions"
        items={items}
        trackBy="name"
        selectionType="single"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.functions.length})` : undefined}
            description="Functions run your code in response to events."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/lambda/create")}>
                  Create function
                </Button>
              </SpaceBetween>
            }
          >
            Functions
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Filter by function name"
            countText={`${filteredItemsCount} matches`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "name",
            header: "Function name",
            sortingField: "name",
            cell: (f) => (
              <Link
                href={open(f.name)}
                onFollow={(e) => {
                  e.preventDefault();
                  router.push(open(f.name));
                }}
              >
                {f.name}
              </Link>
            ),
          },
          { id: "description", header: "Description", cell: (f) => f.description ?? "-" },
          { id: "runtime", header: "Runtime", sortingField: "runtime", cell: (f) => runtimeLabel(f.runtime) },
          { id: "codeSize", header: "Code size", sortingField: "codeSize", cell: (f) => formatBytes(f.codeSize ?? 0) },
          { id: "lastModified", header: "Last modified", sortingField: "lastModified", cell: (f) => formatDate(f.lastModified) },
        ]}
      />
      <ConfirmModal
        visible={deleting && !!selected}
        title="Delete function"
        confirmLabel="Delete"
        confirmPhrase="confirm"
        warning="Deleting a function removes its code and configuration permanently. Its execution role is kept."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const name = selected!.name;
          await run(() => api(`/api/lambda/functions/${name}`, { method: "DELETE" }), `Deleted function "${name}".`);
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
