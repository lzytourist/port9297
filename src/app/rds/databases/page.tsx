"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import CollectionPreferences, { type CollectionPreferencesProps } from "@cloudscape-design/components/collection-preferences";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { clusterHref, DatabaseActions, instanceHref, rdsCrumbs, RdsStatusIndicator, vpcHref } from "@/components/rds";
import { engineLabel, pollRds, type DatabaseRow } from "@/lib/rds";

const COLUMNS = [
  { id: "id", label: "DB identifier", alwaysVisible: true },
  { id: "role", label: "Role" },
  { id: "engine", label: "Engine" },
  { id: "regionAz", label: "Region & AZ" },
  { id: "size", label: "Size" },
  { id: "status", label: "Status" },
  { id: "vpc", label: "VPC" },
  { id: "multiAz", label: "Multi-AZ" },
  { id: "dataApi", label: "RDS Data API" },
];
const DEFAULT_VISIBLE = ["id", "role", "engine", "regionAz", "size", "status", "vpc", "multiAz"];

export default function DatabasesPage() {
  useBreadcrumbs(rdsCrumbs("databases"));
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<{ rows: DatabaseRow[] }>("/api/rds/databases", {
    refreshInterval: (d) => pollRds((d?.rows ?? []).map((r) => r.status)),
  });
  const [prefs, setPrefs] = useState<CollectionPreferencesProps.Preferences>({
    pageSize: 25,
    contentDisplay: COLUMNS.map((c) => ({ id: c.id, visible: DEFAULT_VISIBLE.includes(c.id) })),
  });

  const rows = data?.rows ?? [];
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(rows, {
    filtering: {
      filteringFunction: (r, text) => {
        const q = text.toLowerCase();
        return [r.id, r.role, r.engine, engineLabel(r.engine), r.engineVersion, r.status, r.size, r.vpcId ?? "", r.regionAz].some((v) =>
          v.toLowerCase().includes(q),
        );
      },
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No databases</b>
            <Box color="inherit">Create an Aurora DB cluster or standalone RDS DB instance to get started.</Box>
            <Button onClick={() => router.push("/rds/databases/create")}>Create database</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: (
        <Box textAlign="center" color="inherit">
          <b>No matches</b>
        </Box>
      ),
    },
    pagination: { pageSize: prefs.pageSize },
    selection: { trackBy: "key", keepSelection: true },
  });

  const selectedKey = collectionProps.selectedItems?.[0]?.key;
  const selected = rows.find((r) => r.key === selectedKey) ?? null;

  return (
    <Table
      {...collectionProps}
      variant="full-page"
      loading={isLoading}
      loadingText="Loading databases"
      items={items}
      selectionType="single"
      trackBy="key"
      resizableColumns
      columnDisplay={prefs.contentDisplay}
      ariaLabels={{
        itemSelectionLabel: (_, r) => r.id,
        selectionGroupLabel: "Databases",
      }}
      header={
        <Header
          variant="awsui-h1-sticky"
          counter={data ? `(${rows.length})` : undefined}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
              <DatabaseActions selected={selected} onDone={() => actions.setSelectedItems([])} />
              <Button variant="primary" onClick={() => router.push("/rds/databases/create")}>
                Create database
              </Button>
            </SpaceBetween>
          }
        >
          Databases
        </Header>
      }
      filter={<TextFilter {...filterProps} filteringPlaceholder="Find databases by identifier, engine, or status" countText={`${filteredItemsCount} matches`} />}
      pagination={<Pagination {...paginationProps} />}
      preferences={
        <CollectionPreferences
          title="Preferences"
          confirmLabel="Confirm"
          cancelLabel="Cancel"
          preferences={prefs}
          pageSizePreference={{ title: "Page size", options: [10, 25, 50, 100].map((n) => ({ value: n, label: `${n} databases` })) }}
          contentDisplayPreference={{ title: "Column preferences", options: COLUMNS }}
          onConfirm={({ detail }) => setPrefs(detail)}
        />
      }
      columnDefinitions={[
        {
          id: "id",
          width: 260,
          header: "DB identifier",
          cell: (r) => (
            <span style={r.indented ? { paddingLeft: 20, display: "inline-block" } : undefined}>
              {r.indented ? "↳ " : ""}
              <ConsoleLink href={r.kind === "cluster" ? clusterHref(r.id) : instanceHref(r.id)}>{r.id}</ConsoleLink>
            </span>
          ),
        },
        { id: "role", width: 150, header: "Role", cell: (r) => r.role },
        {
          id: "engine",
          width: 210,
          header: "Engine",
          cell: (r) => `${engineLabel(r.engine)}${r.engineVersion ? ` (${r.engineVersion})` : ""}`,
        },
        { id: "regionAz", width: 130, header: "Region & AZ", cell: (r) => r.regionAz },
        { id: "size", width: 220, header: "Size", cell: (r) => r.size },
        { id: "status", width: 140, header: "Status", cell: (r) => <RdsStatusIndicator status={r.status} /> },
        {
          id: "vpc",
          width: 200,
          header: "VPC",
          cell: (r) => (r.vpcId ? <ConsoleLink href={vpcHref(r.vpcId)}>{r.vpcId}</ConsoleLink> : "-"),
        },
        { id: "multiAz", width: 100, header: "Multi-AZ", cell: (r) => (r.multiAz ? "Yes" : "No") },
        {
          id: "dataApi",
          width: 120,
          header: "RDS Data API",
          cell: (r) => (r.httpEndpointEnabled === undefined ? "-" : r.httpEndpointEnabled ? "Enabled" : "Disabled"),
        },
      ]}
    />
  );
}
