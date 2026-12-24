"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink, Field, LastAccessedTab, PermissionsTab } from "@/components/iam";
import { usePrincipalBreadcrumbs } from "@/components/iam-pages";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { useAction } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { userHref } from "@/lib/iam";

interface Group {
  name: string;
  arn: string;
  createdAt?: string;
  users: { name: string; createdAt?: string }[];
}

export default function GroupPage() {
  const { group } = useParams<{ group: string }>();
  usePrincipalBreadcrumbs("group", group);
  const router = useRouter();
  const run = useAction();
  const { data, error, isLoading, mutate } = useApi<Group>(`/api/iam/groups/${group}`);
  const [selected, setSelected] = useState<Group["users"]>([]);
  const [removing, setRemoving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (isLoading) return <StatusIndicator type="loading">Loading user group</StatusIndicator>;
  if (error || !data) return <StatusIndicator type="error">{error?.message ?? "User group not found."}</StatusIndicator>;

  return (
    <SpaceBetween size="l">
      <Header variant="h1" actions={<Button onClick={() => setDeleting(true)}>Delete</Button>}>
        {group}
      </Header>
      <Container header={<Header variant="h2">Summary</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="User group name">{data.name}</Field>
          <Field label="Creation time">{formatDate(data.createdAt)}</Field>
          <Field label="ARN">
            <CopyToClipboard variant="inline" textToCopy={data.arn} copySuccessText="ARN copied" copyErrorText="Couldn't copy" />
          </Field>
        </ColumnLayout>
      </Container>
      <Tabs
        tabs={[
          {
            id: "users",
            label: "Users",
            content: (
              <Table
                items={data.users}
                trackBy="name"
                selectionType="multi"
                selectedItems={selected}
                onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
                header={
                  <Header
                    counter={`(${data.users.length})`}
                    description="An IAM user is an entity that you create in AWS to represent the person or application that uses it to interact with AWS."
                    actions={
                      <SpaceBetween direction="horizontal" size="xs">
                        <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                        <Button disabled={selected.length === 0} onClick={() => setRemoving(true)}>
                          Remove users
                        </Button>
                        <Button variant="primary" onClick={() => router.push(`/iam/groups/details/${group}/add-users`)}>
                          Add users
                        </Button>
                      </SpaceBetween>
                    }
                  >
                    Users in this group
                  </Header>
                }
                columnDefinitions={[
                  { id: "name", header: "User name", cell: (u) => <ConsoleLink href={userHref(u.name)}>{u.name}</ConsoleLink> },
                  { id: "created", header: "Creation time", cell: (u) => formatDate(u.createdAt) },
                ]}
                empty={
                  <Box textAlign="center" color="inherit">
                    No resources to display
                  </Box>
                }
              />
            ),
          },
          { id: "permissions", label: "Permissions", content: <PermissionsTab kind="group" name={group} /> },
          { id: "last-accessed", label: "Last Accessed", content: <LastAccessedTab arn={data.arn} /> },
        ]}
      />
      <ConfirmModal
        visible={removing && selected.length > 0}
        title={selected.length === 1 ? `Remove ${selected[0].name}?` : `Remove ${selected.length} users?`}
        confirmLabel="Remove users"
        warning="The users lose the permissions this group gives them."
        onDismiss={() => setRemoving(false)}
        onConfirm={async () => {
          const names = selected.map((u) => u.name);
          const done = await run(
            () => api(`/api/iam/groups/${group}/users`, { method: "DELETE", body: JSON.stringify({ userNames: names }) }),
            names.length === 1 ? `User ${names[0]} removed from group.` : `${names.length} users removed from group.`,
          );
          setRemoving(false);
          if (done.ok) setSelected([]);
          await mutate();
        }}
      />
      <ConfirmModal
        visible={deleting}
        title={`Delete ${group}?`}
        confirmLabel="Delete"
        confirmPhrase={group}
        warning="Deleting a user group removes its users from the group and removes the group's policies. Review policies that refer to this group before you delete it."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(() => api(`/api/iam/groups/${group}`, { method: "DELETE" }), `User group ${group} deleted.`, {
            successPath: "/iam/groups",
          });
          setDeleting(false);
          if (done.ok) {
            await invalidate("/api/iam/groups");
            router.push("/iam/groups");
          }
        }}
      />
    </SpaceBetween>
  );
}
