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
import { ConsoleLink } from "@/components/iam";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";

interface RoleRow {
  name: string;
  arn: string;
  createdAt?: string;
  description?: string;
  trustedServices: string[];
}

export default function RolesPage() {
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "Roles", href: "/iam/roles" },
  ]);
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ roles: RoleRow[] }>("/api/iam/roles");
  const [deleting, setDeleting] = useState(false);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(
    data?.roles ?? [],
    {
      filtering: {
        empty: (
          <Box textAlign="center" color="inherit">
            <b>No roles</b>
          </Box>
        ),
        noMatch: (
          <Box textAlign="center" color="inherit">
            <b>No roles match the filter.</b>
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
        loadingText="Loading roles"
        items={items}
        trackBy="name"
        selectionType="single"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.roles.length})` : undefined}
            description="A role is an identity with permissions that a trusted service or user assumes to get temporary credentials."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/iam/roles/create")}>
                  Create role
                </Button>
              </SpaceBetween>
            }
          >
            Roles
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find roles" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "name",
            header: "Role name",
            sortingField: "name",
            cell: (u) => <ConsoleLink href={`/iam/roles/details/${u.name}`}>{u.name}</ConsoleLink>,
          },
          {
            id: "trusted",
            header: "Trusted entities",
            cell: (u) => (u.trustedServices.length ? `AWS Service: ${u.trustedServices.map((s) => s.replace(/\.amazonaws\.com$/, "")).join(", ")}` : "-"),
          },
          { id: "description", header: "Description", cell: (u) => u.description ?? "-" },
          { id: "created", header: "Created", sortingField: "createdAt", cell: (u) => formatDate(u.createdAt) },
        ]}
      />
      <ConfirmModal
        visible={deleting && !!selected}
        title="Delete role"
        confirmLabel="Delete"
        confirmPhrase={selected?.name}
        warning="Attached policies are detached first. Services using this role will lose its permissions."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const name = selected!.name;
          await run(() => api(`/api/iam/roles/${name}`, { method: "DELETE" }), `Deleted role "${name}".`);
          setDeleting(false);
          actions.setSelectedItems([]);
          await mutate();
        }}
      />
    </>
  );
}
