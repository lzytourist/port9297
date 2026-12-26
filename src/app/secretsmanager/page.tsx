"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import CollectionPreferences from "@cloudscape-design/components/collection-preferences";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { ConsoleLink } from "@/components/ConsoleLink";
import { storeValue, useApi, useStoredValue } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { secretCrumbs } from "@/components/secrets";
import { formatDate } from "@/lib/format";
import { secretHref, type SecretSummary } from "@/lib/secrets";

const SHOW_DELETED = "port9297.secrets.showDeleted";

export default function SecretsPage() {
  useBreadcrumbs(secretCrumbs());
  const router = useRouter();
  const showDeleted = useStoredValue(SHOW_DELETED) === "1";
  const { data, isLoading, mutate } = useApi<{ secrets: SecretSummary[] }>(`/api/secrets${showDeleted ? "?deleted=1" : ""}`);
  const [pageSize, setPageSize] = useState(25);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(data?.secrets ?? [], {
    filtering: {
      // Like the console's unfiltered search: name, description, tag keys and values, ignoring case.
      filteringFunction: (s, text) => {
        const q = text.toLowerCase();
        return [s.name, s.description, ...s.tags.flatMap((t) => [t.key, t.value])].some((v) => v.toLowerCase().includes(q));
      },
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No secrets</b>
            <Box color="inherit">You don&apos;t have any secrets in this Region.</Box>
            <Button onClick={() => router.push("/secretsmanager/create")}>Store a new secret</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: <Box textAlign="center" color="inherit"><b>No secrets match</b></Box>,
    },
    pagination: { pageSize },
    sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
  });
  return (
    <Table
      {...collectionProps}
      variant="full-page"
      loading={isLoading}
      loadingText="Loading secrets"
      items={items}
      resizableColumns
      header={
        <Header
          variant="awsui-h1-sticky"
          counter={data ? `(${data.secrets.length})` : undefined}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
              <Button variant="primary" onClick={() => router.push("/secretsmanager/create")}>
                Store a new secret
              </Button>
            </SpaceBetween>
          }
        >
          Secrets
        </Header>
      }
      filter={<TextFilter {...filterProps} filteringPlaceholder="Filter secrets by name, description, tag key or tag value" countText={`${filteredItemsCount} matches`} />}
      pagination={<Pagination {...paginationProps} />}
      preferences={
        <CollectionPreferences
          title="Preferences"
          confirmLabel="Save"
          cancelLabel="Cancel"
          preferences={{ pageSize, custom: showDeleted }}
          pageSizePreference={{ title: "Page size", options: [10, 25, 50, 100].map((n) => ({ value: n, label: `${n} secrets` })) }}
          customPreference={(value: boolean, setValue: (v: boolean) => void) => (
            <Checkbox checked={value} onChange={({ detail }) => setValue(detail.checked)}>
              Show secrets scheduled for deletion
            </Checkbox>
          )}
          onConfirm={({ detail }) => {
            setPageSize(detail.pageSize ?? 25);
            storeValue(SHOW_DELETED, detail.custom ? "1" : "0");
          }}
        />
      }
      columnDefinitions={[
        { id: "name", header: "Secret name", sortingField: "name", cell: (s) => <ConsoleLink href={secretHref(s.name)}>{s.name}</ConsoleLink> },
        { id: "description", header: "Description", sortingField: "description", cell: (s) => s.description || "-" },
        { id: "retrieved", header: "Last retrieved (UTC)", sortingField: "lastRetrieved", cell: (s) => (s.lastRetrieved ? formatDate(s.lastRetrieved) : "-") },
        ...(showDeleted
          ? [{ id: "deleted", header: "Status", cell: (s: SecretSummary) => (s.deletedDate ? <StatusIndicator type="stopped">Scheduled for deletion</StatusIndicator> : <StatusIndicator type="success">Available</StatusIndicator>) }]
          : []),
      ]}
    />
  );
}
