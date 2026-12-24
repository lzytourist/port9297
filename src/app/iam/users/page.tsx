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

interface UserRow {
  name: string;
  arn: string;
  createdAt?: string;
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
        empty: (
          <Box textAlign="center" color="inherit">
            <b>No users</b>
          </Box>
        ),
        noMatch: (
          <Box textAlign="center" color="inherit">
            <b>No users match the filter.</b>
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
        loadingText="Loading users"
        items={items}
        trackBy="name"
        selectionType="single"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.users.length})` : undefined}
            description="An IAM user is an identity with long-term credentials that is used to interact with AWS."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => setDeleting(true)}>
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
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find users" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "name",
            header: "User name",
            sortingField: "name",
            cell: (u) => <ConsoleLink href={`/iam/users/details/${u.name}`}>{u.name}</ConsoleLink>,
          },
          { id: "arn", header: "ARN", cell: (u) => u.arn },
          { id: "created", header: "Created", sortingField: "createdAt", cell: (u) => formatDate(u.createdAt) },
        ]}
      />
      <ConfirmModal
        visible={deleting && !!selected}
        title="Delete user"
        confirmLabel="Delete"
        confirmPhrase={selected?.name}
        warning="The user's access keys, attached policies and group memberships are removed too."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const name = selected!.name;
          await run(() => api(`/api/iam/users/${name}`, { method: "DELETE" }), `Deleted user "${name}".`);
          setDeleting(false);
          actions.setSelectedItems([]);
          await mutate();
        }}
      />
    </>
  );
}
