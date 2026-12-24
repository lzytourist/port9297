"use client";

import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs, usePageChrome } from "@/components/PageChrome";
import { formatDate } from "@/lib/format";
import { regionName } from "@/lib/regions";
import { bucketArn, bucketHref } from "@/lib/s3";

interface Bucket {
  name: string;
  region: string;
  createdAt?: string;
}

export default function BucketsPage() {
  useBreadcrumbs([
    { text: "S3", href: "/s3" },
    { text: "General purpose buckets", href: "/s3" },
  ]);
  const router = useRouter();
  const { flash } = usePageChrome();
  const { data, isLoading, mutate } = useApi<{ buckets: Bucket[] }>("/api/s3/buckets");
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(data?.buckets ?? [], {
    filtering: {
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No buckets</b>
            <Box variant="p" color="inherit">
              You don&apos;t have any buckets.
            </Box>
            <Button onClick={() => router.push("/s3/create")}>Create bucket</Button>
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
              <Button
                iconName="copy"
                disabled={!selected}
                onClick={async () => {
                  await navigator.clipboard.writeText(bucketArn(selected!.name));
                  flash({ type: "success", content: `Copied ARN for ${selected!.name}.` });
                }}
              >
                Copy ARN
              </Button>
              <Button disabled={!selected} onClick={() => router.push(`/s3/buckets/${selected!.name}/empty`)}>
                Empty
              </Button>
              <Button disabled={!selected} onClick={() => router.push(`/s3/buckets/${selected!.name}/delete`)}>
                Delete
              </Button>
              <Button variant="primary" onClick={() => router.push("/s3/create")}>
                Create bucket
              </Button>
            </SpaceBetween>
          }
        >
          General purpose buckets
        </Header>
      }
      filter={<TextFilter {...filterProps} filteringPlaceholder="Find buckets by name" countText={`${filteredItemsCount} matches`} />}
      pagination={<Pagination {...paginationProps} />}
      columnDefinitions={[
        { id: "name", header: "Name", sortingField: "name", cell: (b) => <ConsoleLink href={bucketHref(b.name)}>{b.name}</ConsoleLink> },
        { id: "region", header: "AWS Region", sortingField: "region", cell: (b) => `${regionName(b.region)} ${b.region}` },
        { id: "createdAt", header: "Creation date", sortingField: "createdAt", cell: (b) => formatDate(b.createdAt) },
      ]}
    />
  );
}
