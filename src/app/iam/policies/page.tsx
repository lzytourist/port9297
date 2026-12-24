"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink, policyHref, type PolicyRow } from "@/components/iam";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";

export default function PoliciesPage() {
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "Policies", href: "/iam/policies" },
  ]);
  const router = useRouter();
  const run = useAction();
  const [scope, setScope] = useState("local");
  const { data, isLoading, mutate } = useApi<{ policies: PolicyRow[] }>(
    scope === "all" ? "/api/iam/policies?scope=all" : "/api/iam/policies",
  );
  const [deleting, setDeleting] = useState(false);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(
    data?.policies ?? [],
    {
      filtering: {
        fields: ["name", "description"],
        empty: (
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No customer managed policies</b>
              <Box variant="p" color="inherit">
                Write your own policy, or show the AWS managed ones.
              </Box>
            </SpaceBetween>
          </Box>
        ),
        noMatch: (
          <Box textAlign="center" color="inherit">
            <b>No policies match the filter.</b>
          </Box>
        ),
      },
      pagination: { pageSize: 20 },
      sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
      selection: {},
    },
  );
  const selected = collectionProps.selectedItems?.[0];

  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        loading={isLoading}
        loadingText="Loading policies"
        items={items}
        trackBy="arn"
        selectionType="single"
        isItemDisabled={(p) => p.type === "AWS managed"}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.policies.length})` : undefined}
            description="A policy is a JSON document that grants or denies permissions."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/iam/policies/create")}>
                  Create policy
                </Button>
              </SpaceBetween>
            }
          >
            Policies
          </Header>
        }
        filter={
          <SpaceBetween direction="horizontal" size="m" alignItems="center">
            <TextFilter {...filterProps} filteringPlaceholder="Find policies" countText={`${filteredItemsCount} matches`} />
            <SegmentedControl
              label="Policies to show"
              selectedId={scope}
              onChange={({ detail }) => {
                setScope(detail.selectedId);
                actions.setSelectedItems([]);
              }}
              options={[
                { id: "local", text: "Customer managed" },
                { id: "all", text: "Include AWS managed" },
              ]}
            />
          </SpaceBetween>
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "name",
            header: "Policy name",
            sortingField: "name",
            cell: (p) => <ConsoleLink href={policyHref(p.arn)}>{p.name}</ConsoleLink>,
          },
          { id: "type", header: "Type", sortingField: "type", cell: (p) => p.type },
          { id: "used", header: "Attached entities", sortingField: "attachmentCount", cell: (p) => p.attachmentCount ?? 0 },
          { id: "description", header: "Description", cell: (p) => p.description ?? "-" },
        ]}
      />
      <ConfirmModal
        visible={deleting && !!selected}
        title="Delete policy"
        confirmLabel="Delete"
        confirmPhrase={selected?.name}
        warning="The policy is detached from every user, role and group first."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const { name, arn } = selected!;
          await run(
            () => api(`/api/iam/policy?arn=${encodeURIComponent(arn)}`, { method: "DELETE" }),
            `Deleted policy "${name}".`,
          );
          setDeleting(false);
          actions.setSelectedItems([]);
          await invalidate("/api/iam/policies");
        }}
      />
    </>
  );
}
