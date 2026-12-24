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
import { groupHref } from "@/lib/iam";

interface GroupRow {
  name: string;
  arn: string;
  createdAt?: string;
  users: number;
  policies: number;
}

export default function GroupsPage() {
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "User groups", href: "/iam/groups" },
  ]);
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ groups: GroupRow[] }>("/api/iam/groups");
  const [deleting, setDeleting] = useState(false);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(
    data?.groups ?? [],
    {
      filtering: {
        empty: (
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No user groups</b>
              <Button onClick={() => router.push("/iam/groups/create")}>Create group</Button>
            </SpaceBetween>
          </Box>
        ),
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
  const phrase = selected.length === 1 ? selected[0].name : `${selected.length} user groups`;

  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        loading={isLoading}
        loadingText="Loading user groups"
        items={items}
        trackBy="name"
        selectionType="multi"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.groups.length})` : undefined}
            description="A user group is a collection of IAM users. Use groups to specify permissions for a collection of users."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={selected.length === 0} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/iam/groups/create")}>
                  Create group
                </Button>
              </SpaceBetween>
            }
          >
            User groups
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Search" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "name",
            header: "Group name",
            sortingField: "name",
            cell: (g) => <ConsoleLink href={groupHref(g.name)}>{g.name}</ConsoleLink>,
          },
          { id: "users", header: "Users", sortingField: "users", cell: (g) => g.users },
          { id: "permissions", header: "Permissions", cell: (g) => (g.policies > 0 ? "Defined" : "Not defined") },
          { id: "created", header: "Creation time", sortingField: "createdAt", cell: (g) => formatDate(g.createdAt) },
        ]}
      />
      <ConfirmModal
        visible={deleting && selected.length > 0}
        title={selected.length === 1 ? `Delete ${selected[0].name}?` : `Delete ${selected.length} user groups?`}
        confirmLabel="Delete"
        confirmPhrase={phrase}
        warning="Deleting a user group removes its users from the group and removes the group's policies. Review policies that refer to this group before you delete it."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const names = selected.map((g) => g.name);
          await run(
            async () => {
              for (const name of names) await api(`/api/iam/groups/${name}`, { method: "DELETE" });
            },
            names.length === 1 ? `User group ${names[0]} deleted.` : `${names.length} user groups deleted.`,
          );
          setDeleting(false);
          actions.setSelectedItems([]);
          await mutate();
        }}
      />
    </>
  );
}
