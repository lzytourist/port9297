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
import { ec2Crumbs, groupHref, InstanceButtons, instanceHref, InstanceStateIndicator, pollWhileChanging, StatusCheck } from "@/components/ec2";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { formatDate } from "@/lib/format";
import { STATE_LABELS, type InstanceSummary } from "@/lib/ec2";

const COLUMNS = [
  { id: "name", label: "Name" },
  { id: "id", label: "Instance ID", alwaysVisible: true },
  { id: "state", label: "Instance state" },
  { id: "type", label: "Instance type" },
  { id: "status", label: "Status check" },
  { id: "az", label: "Availability Zone" },
  { id: "publicDns", label: "Public IPv4 DNS" },
  { id: "publicIp", label: "Public IPv4 address" },
  { id: "privateIp", label: "Private IP address" },
  { id: "monitoring", label: "Monitoring" },
  { id: "groups", label: "Security group name" },
  { id: "key", label: "Key name" },
  { id: "launch", label: "Launch time" },
  { id: "platform", label: "Platform details" },
];
const DEFAULT_VISIBLE = ["name", "id", "state", "type", "status", "az", "publicDns", "publicIp", "monitoring", "groups", "key", "launch"];

export default function InstancesPage() {
  useBreadcrumbs(ec2Crumbs("instances"));
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<{ instances: InstanceSummary[] }>("/api/ec2/instances", {
    refreshInterval: (d) => pollWhileChanging((d?.instances ?? []).map((i) => i.state)),
  });
  const [prefs, setPrefs] = useState<CollectionPreferencesProps.Preferences>({
    pageSize: 25,
    contentDisplay: COLUMNS.map((c) => ({ id: c.id, visible: DEFAULT_VISIBLE.includes(c.id) })),
  });
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(data?.instances ?? [], {
    filtering: {
      filteringFunction: (i, text) => {
        const q = text.toLowerCase();
        return [i.name, i.id, i.state, i.type, i.az, i.publicIp ?? "", i.privateIp ?? "", i.keyName ?? "", ...i.securityGroups.map((g) => g.name), ...i.tags.flatMap((t) => [t.key, t.value])].some((v) =>
          v.toLowerCase().includes(q),
        );
      },
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No instances</b>
            <Box color="inherit">You don&apos;t have any instances in this Region.</Box>
            <Button onClick={() => router.push("/ec2/instances/launch")}>Launch instances</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: <Box textAlign="center" color="inherit"><b>No matches</b></Box>,
    },
    pagination: { pageSize: prefs.pageSize },
    sorting: {},
    selection: { trackBy: "id", keepSelection: true },
  });
  // Selection keeps the rows as they were selected: show their current state.
  const selected = (collectionProps.selectedItems ?? []).map((s) => data?.instances.find((i) => i.id === s.id) ?? s);
  return (
    <Table
      {...collectionProps}
      variant="full-page"
      loading={isLoading}
      loadingText="Loading instances"
      items={items}
      selectionType="multi"
      trackBy="id"
      ariaLabels={{ itemSelectionLabel: (_, i) => i.name || i.id, allItemsSelectionLabel: () => "Select all instances", selectionGroupLabel: "Instances" }}
      resizableColumns
      columnDisplay={prefs.contentDisplay}
      header={
        <Header
          variant="awsui-h1-sticky"
          counter={data ? (selected.length ? `(${selected.length}/${data.instances.length})` : `(${data.instances.length})`) : undefined}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
              <InstanceButtons selected={selected} onDone={() => actions.setSelectedItems([])} />
              <Button variant="primary" onClick={() => router.push("/ec2/instances/launch")}>
                Launch instances
              </Button>
            </SpaceBetween>
          }
        >
          Instances
        </Header>
      }
      filter={<TextFilter {...filterProps} filteringPlaceholder="Find instance by attribute or tag" countText={`${filteredItemsCount} matches`} />}
      pagination={<Pagination {...paginationProps} />}
      preferences={
        <CollectionPreferences
          title="Preferences"
          confirmLabel="Confirm"
          cancelLabel="Cancel"
          preferences={prefs}
          pageSizePreference={{ title: "Page size", options: [10, 25, 50, 100].map((n) => ({ value: n, label: `${n} instances` })) }}
          contentDisplayPreference={{ title: "Column preferences", options: COLUMNS }}
          onConfirm={({ detail }) => setPrefs(detail)}
        />
      }
      columnDefinitions={[
        { id: "name", width: 160, header: "Name", sortingField: "name", cell: (i) => i.name || "-" },
        { id: "id", width: 210, header: "Instance ID", sortingField: "id", cell: (i) => <ConsoleLink href={instanceHref(i.id)}>{i.id}</ConsoleLink> },
        {
          id: "state",
          width: 140,
          header: "Instance state",
          sortingComparator: (a, b) => STATE_LABELS[a.state].label.localeCompare(STATE_LABELS[b.state].label),
          cell: (i) => <InstanceStateIndicator state={i.state} />,
        },
        { id: "type", width: 130, header: "Instance type", sortingField: "type", cell: (i) => i.type },
        { id: "status", width: 170, header: "Status check", cell: (i) => <StatusCheck instance={i} /> },
        { id: "az", width: 150, header: "Availability Zone", sortingField: "az", cell: (i) => i.az },
        { id: "publicDns", width: 300, header: "Public IPv4 DNS", cell: (i) => i.publicDns ?? "-" },
        { id: "publicIp", width: 160, header: "Public IPv4 address", cell: (i) => i.publicIp ?? "-" },
        { id: "privateIp", width: 150, header: "Private IP address", cell: (i) => i.privateIp ?? "-" },
        { id: "monitoring", width: 120, header: "Monitoring", cell: (i) => i.monitoring },
        {
          id: "groups",
          width: 180,
          header: "Security group name",
          cell: (i) =>
            i.securityGroups.length ? (
              <SpaceBetween direction="horizontal" size="xxs">
                {i.securityGroups.map((g) => (
                  <ConsoleLink key={g.id} href={groupHref(g.id)}>
                    {g.name}
                  </ConsoleLink>
                ))}
              </SpaceBetween>
            ) : (
              "-"
            ),
        },
        { id: "key", width: 120, header: "Key name", sortingField: "keyName", cell: (i) => i.keyName ?? "-" },
        { id: "launch", width: 200, header: "Launch time", sortingField: "launchTime", cell: (i) => formatDate(i.launchTime) },
        { id: "platform", width: 140, header: "Platform details", cell: (i) => i.platformDetails },
      ]}
    />
  );
}
