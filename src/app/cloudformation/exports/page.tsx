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
import { useBreadcrumbs } from "@/components/PageChrome";
import { cfnCrumbs, copyable, stackHref } from "@/components/cloudformation";
import type { StackExport } from "@/lib/cloudformation";

export default function CloudFormationExportsPage() {
  useBreadcrumbs(cfnCrumbs("exports"));
  const { data, isLoading, mutate } = useApi<{ exports: StackExport[] }>("/api/cloudformation/exports");
  const exportsList = data?.exports ?? [];

  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(exportsList, {
    filtering: {
      filteringFunction: (e, text) => {
        const q = text.toLowerCase();
        return [e.name, e.value, e.exportingStackName, ...e.importingStacks].some((v) => v.toLowerCase().includes(q));
      },
      empty: (
        <Box textAlign="center" color="inherit">
          <b>No exports</b>
          <Box color="inherit">Stack outputs with an Export name appear here and can be referenced across stacks using Fn::ImportValue.</Box>
        </Box>
      ),
      noMatch: (
        <Box textAlign="center" color="inherit">
          <b>No matching exports</b>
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
      loadingText="Loading exports"
      trackBy="name"
      header={
        <Header
          variant="awsui-h1-sticky"
          counter={data ? `(${exportsList.length})` : undefined}
          description="Cross-stack output values exported by CloudFormation stacks in this Region."
          actions={<Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />}
        >
          Exports
        </Header>
      }
      filter={<TextFilter {...filterProps} filteringPlaceholder="Filter exports by name, value, or stack" countText={`${filteredItemsCount} matches`} />}
      pagination={<Pagination {...paginationProps} />}
      columnDefinitions={[
        { id: "name", header: "Export name", cell: (e) => copyable(e.name) },
        { id: "value", header: "Export value", cell: (e) => copyable(e.value) },
        {
          id: "stack",
          header: "Exporting stack",
          cell: (e) =>
            e.exportingStackId ? (
              <ConsoleLink href={stackHref(e.exportingStackId)}>{e.exportingStackName}</ConsoleLink>
            ) : (
              "-"
            ),
        },
        {
          id: "imports",
          header: "Importing stacks",
          cell: (e) => (e.importingStacks.length ? e.importingStacks.join(", ") : "-"),
        },
      ]}
    />
  );
}
