"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import {
  cfnCrumbs,
  CfnDriftIndicator,
  CfnStatusIndicator,
  DeleteStackModal,
  stackHref,
  updateStackHref,
} from "@/components/cloudformation";
import { formatDate } from "@/lib/format";
import { isDeletedStack, pollCfn, type StackFilter, type StackSummary } from "@/lib/cloudformation";

const FILTER_OPTIONS: { value: StackFilter; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "deleted", label: "Deleted" },
  { value: "all", label: "All" },
];

export default function CloudFormationStacksPage() {
  useBreadcrumbs(cfnCrumbs("stacks"));
  const router = useRouter();
  const [statusFilter, setStatusFilter] = useState<StackFilter>("active");
  const [deleting, setDeleting] = useState<StackSummary | null>(null);

  const { data, isLoading, mutate } = useApi<{ stacks: StackSummary[] }>(
    `/api/cloudformation/stacks?filter=${statusFilter}`,
    { refreshInterval: (d) => pollCfn((d?.stacks ?? []).map((s) => s.status)) },
  );

  const stacks = data?.stacks ?? [];
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(stacks, {
    filtering: {
      filteringFunction: (s, text) => {
        const q = text.toLowerCase();
        return [s.name, s.status, s.description ?? "", s.driftStatus].some((v) => v.toLowerCase().includes(q));
      },
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No stacks</b>
            <Box color="inherit">
              {statusFilter === "deleted"
                ? "There are no deleted stacks in this emulator."
                : "Create a CloudFormation stack from a sample template or your own YAML/JSON template."}
            </Box>
            {statusFilter !== "deleted" && (
              <Button onClick={() => router.push("/cloudformation/create")}>Create stack</Button>
            )}
          </SpaceBetween>
        </Box>
      ),
      noMatch: (
        <Box textAlign="center" color="inherit">
          <b>No matching stacks</b>
        </Box>
      ),
    },
    pagination: { pageSize: 25 },
    selection: { trackBy: "id", keepSelection: true },
  });

  const selectedId = collectionProps.selectedItems?.[0]?.id;
  const selected = stacks.find((s) => s.id === selectedId) ?? null;
  const selectedDeleted = selected ? isDeletedStack(selected.status) : false;

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        variant="full-page"
        items={items}
        loading={isLoading}
        loadingText="Loading stacks"
        selectionType="single"
        trackBy="id"
        resizableColumns
        ariaLabels={{
          itemSelectionLabel: (_, s) => s.name,
          selectionGroupLabel: "Stacks",
        }}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${stacks.length})` : undefined}
            description="Provision and update multi-service cloud infrastructure from YAML or JSON templates."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button
                  disabled={!selected || selectedDeleted}
                  onClick={() => selected && router.push(updateStackHref(selected.id))}
                >
                  Update
                </Button>
                <Button
                  disabled={!selected || selectedDeleted}
                  onClick={() => selected && setDeleting(selected)}
                >
                  Delete
                </Button>
                <ButtonDropdown
                  variant="primary"
                  expandToViewport
                  items={[
                    { id: "standard", text: "With new resources (standard)" },
                    { id: "changeset", text: "With new resources (change set)" },
                  ]}
                  onItemClick={({ detail }) =>
                    router.push(detail.id === "changeset" ? "/cloudformation/create?mode=changeset" : "/cloudformation/create")
                  }
                >
                  Create stack
                </ButtonDropdown>
              </SpaceBetween>
            }
          >
            Stacks
          </Header>
        }
        filter={
          <SpaceBetween direction="horizontal" size="xs">
            <TextFilter
              {...filterProps}
              filteringPlaceholder="Filter stacks by name, status, or description"
              countText={`${filteredItemsCount} matches`}
            />
            <Select
              selectedOption={FILTER_OPTIONS.find((o) => o.value === statusFilter) ?? FILTER_OPTIONS[0]}
              options={FILTER_OPTIONS}
              onChange={({ detail }) => {
                setStatusFilter((detail.selectedOption.value as StackFilter) ?? "active");
                actions.setSelectedItems([]);
              }}
            />
          </SpaceBetween>
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "name",
            width: 240,
            header: "Stack name",
            cell: (s) => <ConsoleLink href={stackHref(s.id)}>{s.name}</ConsoleLink>,
          },
          { id: "status", width: 220, header: "Status", cell: (s) => <CfnStatusIndicator status={s.status} /> },
          { id: "created", width: 190, header: "Created time", cell: (s) => formatDate(s.createdAt) },
          { id: "updated", width: 190, header: "Updated time", cell: (s) => formatDate(s.updatedAt) },
          ...(statusFilter !== "active"
            ? [{ id: "deleted", width: 190, header: "Deleted time", cell: (s: StackSummary) => formatDate(s.deletedAt) }]
            : []),
          { id: "drift", width: 140, header: "Drift status", cell: (s) => <CfnDriftIndicator status={s.driftStatus} /> },
          { id: "description", header: "Description", cell: (s) => s.description || "-" },
        ]}
      />

      {deleting && (
        <DeleteStackModal
          stack={deleting}
          onDismiss={() => setDeleting(null)}
          onDone={() => {
            setDeleting(null);
            actions.setSelectedItems([]);
            void mutate();
          }}
        />
      )}
    </SpaceBetween>
  );
}
