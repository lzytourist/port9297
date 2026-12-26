"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { cwCrumbs, dashboardHref } from "@/components/cloudwatch";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { formatBytes, formatDate } from "@/lib/format";
import { dashboardNameError } from "@/lib/cloudwatch";

interface Entry {
  name: string;
  arn: string;
  updated?: string;
  size: number;
}

export default function DashboardsPage() {
  useBreadcrumbs(cwCrumbs("dashboards"));
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ dashboards: Entry[] }>("/api/cloudwatch/dashboards");
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [name, setName] = useState("");
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(data?.dashboards ?? [], {
    filtering: {
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No dashboards</b>
            <Box color="inherit">A dashboard shows graphs, numbers, alarm states, log query results and notes on one page.</Box>
            <Button onClick={() => setCreating(true)}>Create dashboard</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: <Box textAlign="center" color="inherit"><b>No matches</b></Box>,
    },
    pagination: { pageSize: 25 },
    sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
    selection: { trackBy: "name", keepSelection: false },
  });
  const selected = collectionProps.selectedItems ?? [];
  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        items={items}
        loading={isLoading}
        loadingText="Loading dashboards"
        selectionType="multi"
        trackBy="name"
        ariaLabels={{ itemSelectionLabel: (_, d) => d.name, allItemsSelectionLabel: () => "Select all dashboards", selectionGroupLabel: "Dashboards" }}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.dashboards.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected.length} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => setCreating(true)}>
                  Create dashboard
                </Button>
              </SpaceBetween>
            }
          >
            Custom dashboards
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Filter dashboards" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", sortingField: "name", cell: (d) => <ConsoleLink href={dashboardHref(d.name)}>{d.name}</ConsoleLink> },
          { id: "updated", header: "Last updated (UTC)", sortingField: "updated", cell: (d) => (d.updated ? formatDate(d.updated) : "-") },
          { id: "size", header: "Size", sortingField: "size", cell: (d) => formatBytes(d.size) },
        ]}
      />
      {creating && (
        <FormModal
          title="Create new dashboard"
          submitLabel="Create dashboard"
          problem={dashboardNameError(name)}
          onDismiss={() => setCreating(false)}
          onSubmit={async (run2) => {
            const r = await run2(() => api("/api/cloudwatch/dashboards", { method: "POST", body: JSON.stringify({ name, body: '{"widgets":[]}', create: true }) }), undefined, { inlineError: true });
            if (r.ok) {
              await invalidate("/api/cloudwatch/dashboards");
              router.push(`${dashboardHref(name)}&add=1`);
            }
            return r;
          }}
        >
          <FormField label="Dashboard name" constraintText="Letters, numbers, hyphens (-) and underscores (_), up to 255 characters.">
            <Input value={name} autoFocus onChange={({ detail }) => setName(detail.value)} />
          </FormField>
        </FormModal>
      )}
      <ConfirmModal
        visible={deleting}
        title={selected.length === 1 ? "Delete dashboard" : `Delete ${selected.length} dashboards`}
        confirmLabel="Delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const names = selected.map((d) => d.name);
          const r = await run(() => api("/api/cloudwatch/dashboards", { method: "DELETE", body: JSON.stringify({ names }) }), `Successfully deleted ${names.length === 1 ? `dashboard ${names[0]}` : `${names.length} dashboards`}.`);
          setDeleting(false);
          if (r.ok) {
            actions.setSelectedItems([]);
            await mutate();
          }
        }}
      >
        <Box>Delete {selected.length === 1 ? <b>{selected[0]?.name}</b> : `${selected.length} dashboards`}? You can&apos;t undo this.</Box>
      </ConfirmModal>
    </>
  );
}
