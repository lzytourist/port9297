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
import { formatDate } from "@/lib/format";

interface Bucket {
  name: string;
  createdAt?: string;
}

export default function BucketsPage() {
  useBreadcrumbs([
    { text: "S3", href: "/s3" },
    { text: "Buckets", href: "/s3" },
  ]);
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ buckets: Bucket[] }>("/api/s3/buckets");
  const [dialog, setDialog] = useState<"delete" | "empty" | null>(null);

  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(
    data?.buckets ?? [],
    {
      filtering: {
        empty: (
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No buckets</b>
              <Box variant="p" color="inherit">
                A bucket is a container for objects (files) in S3.
              </Box>
              <Button onClick={() => router.push("/s3/create")}>Create bucket</Button>
            </SpaceBetween>
          </Box>
        ),
        noMatch: (
          <Box textAlign="center" color="inherit">
            <b>No buckets match the filter.</b>
          </Box>
        ),
      },
      pagination: { pageSize: 20 },
      sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
      selection: {},
    },
  );
  const selected = collectionProps.selectedItems?.[0];

  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        loading={isLoading}
        loadingText="Loading buckets"
        items={items}
        trackBy="name"
        selectionType="single"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.buckets.length})` : undefined}
            description="Buckets are containers for data stored in S3."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => setDialog("empty")}>
                  Empty
                </Button>
                <Button disabled={!selected} onClick={() => setDialog("delete")}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/s3/create")}>
                  Create bucket
                </Button>
              </SpaceBetween>
            }
          >
            Buckets
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find buckets by name"
            countText={`${filteredItemsCount} matches`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "name",
            header: "Name",
            sortingField: "name",
            cell: (b) => (
              <Link
                href={`/s3/buckets/${b.name}`}
                onFollow={(e) => {
                  e.preventDefault();
                  router.push(`/s3/buckets/${b.name}`);
                }}
              >
                {b.name}
              </Link>
            ),
          },
          { id: "createdAt", header: "Creation date", sortingField: "createdAt", cell: (b) => formatDate(b.createdAt) },
        ]}
      />

      <ConfirmModal
        visible={dialog === "delete" && !!selected}
        title="Delete bucket"
        confirmLabel="Delete bucket"
        confirmPhrase={selected?.name}
        warning="Deleting a bucket can't be undone. A bucket must be empty before it can be deleted."
        onDismiss={() => setDialog(null)}
        onConfirm={async () => {
          const name = selected!.name;
          await run(() => api(`/api/s3/buckets/${name}`, { method: "DELETE" }), `Deleted bucket "${name}".`);
          setDialog(null);
          actions.setSelectedItems([]);
          await mutate();
        }}
      />

      <ConfirmModal
        visible={dialog === "empty" && !!selected}
        title="Empty bucket"
        confirmLabel="Empty"
        confirmPhrase="permanently delete"
        warning="Emptying a bucket deletes all objects in it, and this can't be undone."
        onDismiss={() => setDialog(null)}
        onConfirm={async () => {
          const name = selected!.name;
          await run(
            () => api<{ deleted: number }>(`/api/s3/buckets/${name}/empty`, { method: "POST" }),
            (r) => `Emptied bucket "${name}": deleted ${r.deleted} object${r.deleted === 1 ? "" : "s"}.`,
          );
          setDialog(null);
        }}
      />
    </>
  );
}
