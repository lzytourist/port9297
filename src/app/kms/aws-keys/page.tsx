"use client";

import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { kmsCrumbs, KeyState } from "@/components/kms";
import { useBreadcrumbs } from "@/components/PageChrome";
import { keyHref, type KeySummary } from "@/lib/kms";

/** The keys AWS services made in the account the first time they encrypted something for you. */
export default function AwsManagedKeysPage() {
  useBreadcrumbs(kmsCrumbs(undefined, "aws"));
  const { data, isLoading, mutate } = useApi<{ keys: KeySummary[] }>("/api/kms/keys?manager=aws");
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(
    (data?.keys ?? []).map((k) => ({ ...k, alias: k.aliases[0] ?? "" })),
    {
      filtering: {
        filteringFunction: (k, text) => [...k.aliases, k.id].some((v) => v.toLowerCase().includes(text.toLowerCase())),
        empty: (
          <Box textAlign="center" color="inherit">
            <b>No AWS managed keys</b>
            <Box color="inherit">A service makes its AWS managed key the first time it encrypts a resource with it.</Box>
          </Box>
        ),
        noMatch: <Box textAlign="center" color="inherit"><b>No matches</b></Box>,
      },
      pagination: { pageSize: 25 },
      sorting: { defaultState: { sortingColumn: { sortingField: "alias" } } },
    },
  );
  return (
    <Table
      {...collectionProps}
      variant="full-page"
      loading={isLoading}
      loadingText="Loading keys"
      items={items}
      header={
        <Header variant="awsui-h1-sticky" counter={data ? `(${data.keys.length})` : undefined} actions={<Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />}>
          AWS managed keys
        </Header>
      }
      filter={<TextFilter {...filterProps} filteringPlaceholder="Filter keys by alias or key ID" countText={`${filteredItemsCount} matches`} />}
      pagination={<Pagination {...paginationProps} />}
      columnDefinitions={[
        { id: "aliases", header: "Aliases", sortingField: "alias", cell: (k) => <ConsoleLink href={keyHref(k.id)}>{k.aliases.map((a) => a.replace(/^alias\//, "")).join(", ") || "-"}</ConsoleLink> },
        { id: "id", header: "Key ID", sortingField: "id", cell: (k) => <ConsoleLink href={keyHref(k.id)}>{k.id}</ConsoleLink> },
        { id: "state", header: "Status", cell: (k) => <KeyState state={k.state} /> },
      ]}
    />
  );
}
