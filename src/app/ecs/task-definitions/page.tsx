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
import { ecsCrumbs, ecsTaskDefFamilyHref, ecsTaskDefHref } from "@/components/containers";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import type { EcsTaskDefFamilySummary } from "@/lib/containers";

export default function EcsTaskDefinitionsPage() {
  useBreadcrumbs(ecsCrumbs("task-definitions"));
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<{ families: EcsTaskDefFamilySummary[] }>("/api/ecs/task-definitions");

  const families = data?.families ?? [];
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(families, {
    filtering: {
      filteringFunction: (f, text) => f.family.toLowerCase().includes(text.toLowerCase()),
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No task definitions</b>
            <Box color="inherit">Register a task definition specifying container images, CPU/memory, ports, and CloudWatch Logs.</Box>
            <Button onClick={() => router.push("/ecs/task-definitions/create")}>Create new task definition</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: (
        <Box textAlign="center">
          <b>No matching task definitions</b>
        </Box>
      ),
    },
    pagination: { pageSize: 25 },
  });

  return (
    <Table
      {...collectionProps}
      variant="full-page"
      items={items}
      loading={isLoading}
      trackBy="family"
      header={
        <Header
          variant="awsui-h1-sticky"
          counter={data ? `(${families.length})` : undefined}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
              <Button variant="primary" onClick={() => router.push("/ecs/task-definitions/create")}>
                Create new task definition
              </Button>
            </SpaceBetween>
          }
        >
          Task definitions
        </Header>
      }
      filter={<TextFilter {...filterProps} filteringPlaceholder="Find task definition families" countText={`${filteredItemsCount} matches`} />}
      pagination={<Pagination {...paginationProps} />}
      columnDefinitions={[
        {
          id: "family",
          header: "Task definition family",
          cell: (f) => <ConsoleLink href={ecsTaskDefFamilyHref(f.family)}>{f.family}</ConsoleLink>,
        },
        {
          id: "latest",
          header: "Latest revision",
          cell: (f) => (
            <ConsoleLink href={ecsTaskDefHref(`${f.family}:${f.latestRevision}`)}>
              {f.family}:{f.latestRevision}
            </ConsoleLink>
          ),
        },
        { id: "count", header: "Active revisions", cell: (f) => String(f.activeCount) },
        {
          id: "actions",
          header: "Actions",
          cell: (f) => (
            <ConsoleLink href={`/ecs/task-definitions/create?family=${encodeURIComponent(f.family)}`}>
              Create new revision
            </ConsoleLink>
          ),
        },
      ]}
    />
  );
}
