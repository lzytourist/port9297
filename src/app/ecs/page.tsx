"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import {
  ecsClusterHref,
  ecsCrumbs,
  EcsStatusIndicator,
  refreshContainers,
} from "@/components/containers";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { pollEcs, type EcsClusterSummary } from "@/lib/containers";

export default function EcsClustersPage() {
  useBreadcrumbs(ecsCrumbs("clusters", { text: "Clusters", href: "/ecs" }));
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ clusters: EcsClusterSummary[] }>("/api/ecs/clusters", {
    refreshInterval: (d) => pollEcs((d?.clusters ?? []).map((c) => c.status)),
  });
  const [deleting, setDeleting] = useState<EcsClusterSummary | null>(null);

  const clusters = data?.clusters ?? [];
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(clusters, {
    filtering: {
      filteringFunction: (c, text) => {
        const q = text.toLowerCase();
        return [c.name, c.status, ...c.capacityProviders].some((v) => v.toLowerCase().includes(q));
      },
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No ECS clusters</b>
            <Box color="inherit">Create an Amazon ECS cluster to run containerized Fargate services and tasks.</Box>
            <Button onClick={() => router.push("/ecs/clusters/create")}>Create cluster</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: (
        <Box textAlign="center">
          <b>No matching clusters</b>
        </Box>
      ),
    },
    pagination: { pageSize: 25 },
    selection: { trackBy: "name" },
  });

  const selected = collectionProps.selectedItems?.[0] ?? null;

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        variant="full-page"
        items={items}
        loading={isLoading}
        selectionType="single"
        trackBy="name"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${clusters.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => selected && setDeleting(selected)}>
                  Delete cluster
                </Button>
                <Button variant="primary" onClick={() => router.push("/ecs/clusters/create")}>
                  Create cluster
                </Button>
              </SpaceBetween>
            }
          >
            Clusters
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find clusters" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Cluster name", cell: (c) => <ConsoleLink href={ecsClusterHref(c.name)}>{c.name}</ConsoleLink> },
          { id: "status", header: "Status", cell: (c) => <EcsStatusIndicator status={c.status} /> },
          { id: "svcs", header: "Active services", cell: (c) => String(c.activeServicesCount) },
          { id: "running", header: "Running tasks", cell: (c) => String(c.runningTasksCount) },
          { id: "pending", header: "Pending tasks", cell: (c) => String(c.pendingTasksCount) },
          { id: "cp", header: "Infrastructure", cell: (c) => c.capacityProviders.join(", ") || "FARGATE" },
          { id: "ci", header: "Container Insights", cell: (c) => (c.containerInsights ? "Enabled" : "Disabled") },
        ]}
      />

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete cluster ${deleting.name}`}
          confirmLabel="Delete"
          confirmPhrase={deleting.name}
          warning={
            deleting.activeServicesCount > 0 || deleting.runningTasksCount > 0
              ? "Delete active services and stop running tasks in this cluster first."
              : undefined
          }
          onDismiss={() => setDeleting(null)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/ecs/cluster?name=${encodeURIComponent(deleting.name)}`, { method: "DELETE" }),
              `Cluster ${deleting.name} deleted.`,
            );
            if (res.ok) {
              setDeleting(null);
              actions.setSelectedItems([]);
              await refreshContainers();
            }
          }}
        >
          <Box>
            Permanently delete ECS cluster <b>{deleting.name}</b>?
          </Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
