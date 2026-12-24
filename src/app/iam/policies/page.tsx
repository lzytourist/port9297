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
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink, type PolicyRow } from "@/components/iam";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { policyHref } from "@/lib/iam";

const TYPES = [
  { value: "all", label: "All types" },
  { value: "AWS managed", label: "AWS managed" },
  { value: "Customer managed", label: "Customer managed" },
];

function usedAs(p: PolicyRow) {
  const uses = [
    ...(p.attachmentCount ? [`Permissions policy (${p.attachmentCount})`] : []),
    ...(p.boundaryCount ? [`Boundary (${p.boundaryCount})`] : []),
  ];
  return uses.length ? uses.join(", ") : "None";
}

export default function PoliciesPage() {
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "Policies", href: "/iam/policies" },
  ]);
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ policies: PolicyRow[] }>("/api/iam/policies?scope=all");
  const [type, setType] = useState("all");
  const [deleting, setDeleting] = useState(false);
  const policies = (data?.policies ?? []).filter((p) => type === "all" || p.type === type);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(policies, {
    filtering: {
      fields: ["name", "description"],
      noMatch: (
        <Box textAlign="center" color="inherit">
          <b>No matches</b>
        </Box>
      ),
    },
    pagination: { pageSize: 25 },
    sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
  });
  const [selected, setSelected] = useState<PolicyRow[]>([]);
  const target = selected[0];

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
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.policies.length})` : undefined}
            description="A policy is an object in AWS that defines permissions."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <ButtonDropdown
                  disabled={!target}
                  items={[
                    { id: "attach", text: "Attach" },
                    { id: "detach", text: "Detach", disabled: !target?.attachmentCount },
                    { id: "delete", text: "Delete", disabled: target?.type !== "Customer managed" },
                  ]}
                  onItemClick={({ detail }) => {
                    if (!target) return;
                    if (detail.id === "delete") setDeleting(true);
                    else if (detail.id === "attach") router.push(`/iam/policies/attach?arn=${encodeURIComponent(target.arn)}`);
                    else router.push(`${policyHref(target.arn)}&tab=entities`);
                  }}
                >
                  Actions
                </ButtonDropdown>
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
          <SpaceBetween direction="horizontal" size="xs">
            <TextFilter {...filterProps} filteringPlaceholder="Search" countText={`${filteredItemsCount} matches`} />
            <Select
              ariaLabel="Filter by Type"
              selectedOption={TYPES.find((t) => t.value === type) ?? null}
              options={TYPES}
              onChange={({ detail }) => {
                setType(detail.selectedOption.value!);
                actions.setCurrentPage(1);
              }}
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
          { id: "used", header: "Used as", cell: usedAs },
          { id: "description", header: "Description", cell: (p) => p.description || "-", maxWidth: 480 },
        ]}
      />
      <ConfirmModal
        visible={deleting && !!target}
        title={`Delete ${target?.name}?`}
        confirmLabel="Delete"
        confirmPhrase={target?.name}
        warning="Deleting a policy detaches it from every user, group and role it's attached to, and deletes all its versions. This can't be undone."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          if (!target) return;
          await run(
            () => api(`/api/iam/policy?arn=${encodeURIComponent(target.arn)}`, { method: "DELETE" }),
            `Policy ${target.name} deleted.`,
          );
          setDeleting(false);
          setSelected([]);
          await mutate();
        }}
      />
    </>
  );
}
