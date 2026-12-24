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
import type { UserRow } from "@/components/iam-pages";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { userHref } from "@/lib/iam";

/** "5 days" style age, as in the console's key age column. */
function age(iso?: string): string {
  if (!iso) return "-";
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days < 1) return "Today";
  return `${days} day${days === 1 ? "" : "s"}`;
}

export default function UsersPage() {
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "Users", href: "/iam/users" },
  ]);
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ users: UserRow[] }>("/api/iam/users");
  const [deleting, setDeleting] = useState(false);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(
    data?.users ?? [],
    {
      filtering: {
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
  const phrase = selected.length === 1 ? selected[0].name : "confirm";

  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        loading={isLoading}
        loadingText="Loading users"
        items={items}
        trackBy="name"
        selectionType="multi"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.users.length})` : undefined}
            description="An IAM user is an identity with long-term credentials that is used to interact with AWS in an account."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={selected.length === 0} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/iam/users/create")}>
                  Create user
                </Button>
              </SpaceBetween>
            }
          >
            Users
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Search" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "name",
            header: "User name",
            sortingField: "name",
            cell: (u) => <ConsoleLink href={userHref(u.name)}>{u.name}</ConsoleLink>,
          },
          { id: "path", header: "Path", cell: (u) => u.path ?? "/" },
          { id: "groups", header: "Groups", sortingField: "groups", cell: (u) => u.groups },
          { id: "last", header: "Last activity", cell: (u) => (u.passwordLastUsed ? formatDate(u.passwordLastUsed) : "-") },
          { id: "signin", header: "Console last sign-in", cell: (u) => (u.passwordLastUsed ? formatDate(u.passwordLastUsed) : "-") },
          { id: "key", header: "Access key ID", cell: (u) => (u.accessKeyId ? `Active - ${u.accessKeyId}` : "-") },
          { id: "keyage", header: "Active key age", cell: (u) => age(u.accessKeyCreatedAt) },
          { id: "created", header: "Creation time", sortingField: "createdAt", cell: (u) => formatDate(u.createdAt) },
        ]}
      />
      <ConfirmModal
        visible={deleting && selected.length > 0}
        title={selected.length === 1 ? `Delete ${selected[0].name}?` : `Delete ${selected.length} users?`}
        confirmLabel="Delete"
        confirmPhrase={phrase}
        warning="Deleting a user also deletes its access keys, password, inline policies and group memberships. This can't be undone."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const names = selected.map((u) => u.name);
          await run(
            async () => {
              for (const name of names) await api(`/api/iam/users/${name}`, { method: "DELETE" });
            },
            names.length === 1 ? `User ${names[0]} deleted.` : `${names.length} users deleted.`,
          );
          setDeleting(false);
          actions.setSelectedItems([]);
          await mutate();
        }}
      />
    </>
  );
}
