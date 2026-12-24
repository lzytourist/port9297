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
import { roleHref } from "@/lib/iam";

interface RoleRow {
  name: string;
  arn: string;
  createdAt?: string;
  description?: string;
  trustedEntities: string[];
  lastActivity?: string;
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
        fields: ["name", "description"],
        noMatch: (
          <Box textAlign="center" color="inherit">
            <b>No matches</b>
          </Box>
        ),
      },
      pagination: { pageSize: 20 },
      sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
      selection: {},
    },
  );
  const selected = collectionProps.selectedItems ?? [];
  const phrase = selected.length === 1 ? selected[0].name : "delete";

  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        loading={isLoading}
        loadingText="Loading roles"
        items={items}
        trackBy="name"
        selectionType="multi"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.roles.length})` : undefined}
            description="An IAM role is an identity you can create that has specific permissions with credentials that are valid for short durations. Roles can be assumed by entities that you trust."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={selected.length === 0} onClick={() => setDeleting(true)}>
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
        filter={<TextFilter {...filterProps} filteringPlaceholder="Search" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "name",
            header: "Role name",
            sortingField: "name",
            cell: (r) => <ConsoleLink href={roleHref(r.name)}>{r.name}</ConsoleLink>,
          },
          {
            id: "trusted",
            header: "Trusted entities",
            cell: (r) => (r.trustedEntities.length ? r.trustedEntities.join(", ") : "-"),
          },
          { id: "last", header: "Last activity", cell: (r) => (r.lastActivity ? formatDate(r.lastActivity) : "-") },
        ]}
      />
      <ConfirmModal
        visible={deleting && selected.length > 0}
        title={selected.length === 1 ? `Delete ${selected[0].name}?` : `Delete ${selected.length} roles?`}
        confirmLabel="Delete"
        confirmPhrase={phrase}
        warning="Deleting a role also removes its attached policies and inline policies. Anything that uses the role loses its permissions."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const names = selected.map((r) => r.name);
          await run(
            async () => {
              for (const name of names) await api(`/api/iam/roles/${name}`, { method: "DELETE" });
            },
            names.length === 1 ? `Role ${names[0]} deleted.` : `${names.length} roles deleted.`,
          );
          setDeleting(false);
          actions.setSelectedItems([]);
          await mutate();
        }}
      />
    </>
  );
}
