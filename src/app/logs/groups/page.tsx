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
import { useApi } from "@/components/InstanceProvider";
import { DeleteGroupsModal, DeletionProtectionModal, groupCrumbs, RetentionModal } from "@/components/logs";
import { useBreadcrumbs } from "@/components/PageChrome";
import { formatDate } from "@/lib/format";
import { bytesLabel, groupHref, groupPageHref, insightsHref, logClassLabel, retentionLabel, tailHref, type LogGroupSummary } from "@/lib/logs";

export default function LogGroupsPage() {
  useBreadcrumbs(groupCrumbs());
  const router = useRouter();
  const { data, isLoading, error, mutate } = useApi<{ groups: LogGroupSummary[] }>("/api/logs/groups");
  const [modal, setModal] = useState<"retention" | "protection" | "delete" | null>(null);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(data?.groups ?? [], {
    filtering: {
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No log groups</b>
            <Box color="inherit">You don&apos;t have any log groups in this Region.</Box>
            <Button onClick={() => router.push("/logs/groups/create")}>Create log group</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: <Box textAlign="center" color="inherit"><b>No matches</b></Box>,
    },
    pagination: { pageSize: 50 },
    sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
    selection: {},
  });
  const selected = [...(collectionProps.selectedItems ?? [])];
  const one = selected.length === 1 ? selected[0] : null;
  const done = () => {
    setModal(null);
    actions.setSelectedItems([]);
    void mutate();
  };

  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        selectionType="multi"
        trackBy="name"
        loading={isLoading}
        loadingText="Loading log groups"
        items={items}
        resizableColumns
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? (selected.length ? `(${selected.length}/${data.groups.length})` : `(${data.groups.length})`) : undefined}
            description="A log group is a group of log streams that share the same retention, monitoring, and access control settings."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <ButtonDropdown
                  items={[
                    { id: "retention", text: "Edit retention setting(s)", disabled: !selected.length },
                    { id: "protection", text: "Edit deletion protection", disabled: !one },
                    { id: "delete", text: "Delete log group(s)", disabled: !selected.length },
                    { id: "metric", text: "Create metric filter", disabled: !one },
                    {
                      id: "subscriptions",
                      text: "Subscription filters",
                      disabled: !one,
                      items: [
                        { id: "sub-lambda", text: "Create Lambda subscription filter" },
                        { id: "sub-kinesis", text: "Create Kinesis subscription filter" },
                      ],
                    },
                    { id: "export", text: "Export data to Amazon S3", disabled: !one },
                    { id: "exports", text: "View all exports to Amazon S3" },
                    { id: "protect", text: "Create data protection policy", disabled: !one },
                  ]}
                  onItemClick={({ detail }) => {
                    const name = one?.name ?? "";
                    switch (detail.id) {
                      case "retention":
                      case "protection":
                      case "delete":
                        setModal(detail.id);
                        break;
                      case "metric":
                        router.push(groupPageHref("metric-filter", name));
                        break;
                      case "sub-lambda":
                        router.push(groupPageHref("subscription-filter", name, { type: "lambda" }));
                        break;
                      case "sub-kinesis":
                        router.push(groupPageHref("subscription-filter", name, { type: "kinesis" }));
                        break;
                      case "export":
                        router.push(groupPageHref("export", name));
                        break;
                      case "exports":
                        router.push("/logs/exports");
                        break;
                      case "protect":
                        router.push(groupPageHref("data-protection", name));
                        break;
                    }
                  }}
                >
                  Actions
                </ButtonDropdown>
                <Button disabled={!selected.length} onClick={() => router.push(insightsHref(selected.map((g) => g.name)))}>
                  View in Logs Insights
                </Button>
                <Button disabled={!selected.length || selected.length > 10} onClick={() => router.push(tailHref(selected.map((g) => g.name)))}>
                  Start tailing
                </Button>
                <Button variant="primary" onClick={() => router.push("/logs/groups/create")}>
                  Create log group
                </Button>
              </SpaceBetween>
            }
          >
            Log groups
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Filter log groups or try prefix search" countText={`${filteredItemsCount ?? 0} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Log group", sortingField: "name", cell: (g) => <ConsoleLink href={groupHref(g.name)}>{g.name}</ConsoleLink> },
          { id: "class", header: "Log class", sortingField: "logClass", cell: (g) => logClassLabel(g.logClass) },
          { id: "protection", header: "Data protection", cell: (g) => (g.dataProtection === "ACTIVATED" ? "Activated" : "-") },
          { id: "retention", header: "Retention", sortingComparator: (a, b) => (a.retentionDays ?? 1e9) - (b.retentionDays ?? 1e9), cell: (g) => retentionLabel(g.retentionDays) },
          { id: "filters", header: "Metric filters", sortingField: "metricFilterCount", cell: (g) => g.metricFilterCount || "-" },
          { id: "deletion", header: "Deletion protection", cell: (g) => (g.deletionProtection ? <StatusIndicator type="success">On</StatusIndicator> : "Off") },
          { id: "kms", header: "KMS key ID", cell: (g) => g.kmsKeyId?.split("/").pop() ?? "-" },
          { id: "bytes", header: "Stored bytes", sortingField: "storedBytes", cell: (g) => bytesLabel(g.storedBytes) },
          { id: "created", header: "Creation time", sortingField: "createdAt", cell: (g) => formatDate(g.createdAt) },
        ]}
        empty={error ? <Box textAlign="center" color="text-status-error">{error.message}</Box> : collectionProps.empty}
      />
      {modal === "retention" && <RetentionModal groups={selected} onDismiss={() => setModal(null)} onDone={done} />}
      {modal === "protection" && one && <DeletionProtectionModal group={one} onDismiss={() => setModal(null)} onDone={done} />}
      {modal === "delete" && <DeleteGroupsModal groups={selected} onDismiss={() => setModal(null)} onDeleted={done} />}
    </>
  );
}
