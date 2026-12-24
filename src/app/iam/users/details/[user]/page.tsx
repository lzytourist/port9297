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
import { ConsoleLink, Field, LastAccessedTab, PermissionsTab, TagsTab } from "@/components/iam";
import { usePrincipalBreadcrumbs } from "@/components/iam-pages";
import { SecurityCredentials, type User } from "@/components/iam-credentials";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { useAction } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { groupHref, userHref } from "@/lib/iam";

export default function UserPage() {
  const { user } = useParams<{ user: string }>();
  usePrincipalBreadcrumbs("user", user);
  const router = useRouter();
  const run = useAction();
  const { data, error, isLoading, mutate } = useApi<User>(`/api/iam/users/${user}`);
  const [deleting, setDeleting] = useState(false);
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [removingGroups, setRemovingGroups] = useState(false);

  if (isLoading) return <StatusIndicator type="loading">Loading user</StatusIndicator>;
  if (error || !data) return <StatusIndicator type="error">{error?.message ?? "User not found."}</StatusIndicator>;
  const keys = data.accessKeys;
  const keyText = (i: number) =>
    keys[i] ? `${keys[i].id} - ${keys[i].status} - ${keys[i].createdAt ? formatDate(keys[i].createdAt) : ""}` : (
      <ConsoleLink href={`${userHref(user)}/create-access-key`}>Create access key</ConsoleLink>
    );

  return (
    <SpaceBetween size="l">
      <Header variant="h1" actions={<Button onClick={() => setDeleting(true)}>Delete</Button>}>
        {user}
      </Header>
      <Container header={<Header variant="h2">Summary</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <SpaceBetween size="l">
            <Field label="ARN">
              <CopyToClipboard variant="inline" textToCopy={data.arn} copySuccessText="ARN copied" copyErrorText="Couldn't copy" />
            </Field>
            <Field label="Created">{formatDate(data.createdAt)}</Field>
          </SpaceBetween>
          <SpaceBetween size="l">
            <Field label="Console access">
              {data.consoleAccess ? <StatusIndicator>Enabled</StatusIndicator> : <StatusIndicator type="stopped">Disabled</StatusIndicator>}
            </Field>
            <Field label="Last console sign-in">{data.passwordLastUsed ? formatDate(data.passwordLastUsed) : "-"}</Field>
          </SpaceBetween>
          <SpaceBetween size="l">
            <Field label="Access key 1">{keyText(0)}</Field>
            {keys.length > 0 && <Field label="Access key 2">{keyText(1)}</Field>}
          </SpaceBetween>
        </ColumnLayout>
      </Container>
      <Tabs
        tabs={[
          {
            id: "permissions",
            label: "Permissions",
            content: <PermissionsTab kind="user" name={user} boundary={data.permissionsBoundary} onChanged={() => mutate()} />,
          },
          {
            id: "groups",
            label: "Groups",
            content: (
              <Table
                items={data.groups.map((name) => ({ name }))}
                trackBy="name"
                selectionType="multi"
                selectedItems={selectedGroups.map((name) => ({ name }))}
                onSelectionChange={({ detail }) => setSelectedGroups(detail.selectedItems.map((g) => g.name))}
                header={
                  <Header
                    counter={`(${data.groups.length})`}
                    description="A user can be a member of up to 10 user groups at a time."
                    actions={
                      <SpaceBetween direction="horizontal" size="xs">
                        <Button disabled={selectedGroups.length === 0} onClick={() => setRemovingGroups(true)}>
                          Remove
                        </Button>
                        <Button variant="primary" onClick={() => router.push(`${userHref(user)}/add-groups`)}>
                          Add user to groups
                        </Button>
                      </SpaceBetween>
                    }
                  >
                    User groups membership
                  </Header>
                }
                columnDefinitions={[
                  { id: "name", header: "Group name", cell: (g) => <ConsoleLink href={groupHref(g.name)}>{g.name}</ConsoleLink> },
                ]}
                empty={
                  <Box textAlign="center" color="inherit">
                    No resources to display
                  </Box>
                }
              />
            ),
          },
          { id: "tags", label: "Tags", content: <TagsTab apiPath={`/api/iam/users/${user}/tags`} resource="user" /> },
          {
            id: "credentials",
            label: "Security credentials",
            content: <SecurityCredentials user={data} onChanged={() => mutate()} />,
          },
          { id: "last-accessed", label: "Last Accessed", content: <LastAccessedTab arn={data.arn} /> },
        ]}
      />
      <ConfirmModal
        visible={removingGroups && selectedGroups.length > 0}
        title={`Remove ${user} from ${selectedGroups.length === 1 ? selectedGroups[0] : `${selectedGroups.length} groups`}?`}
        confirmLabel="Remove"
        warning="The user loses the permissions these groups give them."
        onDismiss={() => setRemovingGroups(false)}
        onConfirm={async () => {
          const done = await run(
            () => api(`/api/iam/users/${user}/groups`, { method: "DELETE", body: JSON.stringify({ groups: selectedGroups }) }),
            `User ${user} removed from ${selectedGroups.length === 1 ? "group" : "groups"}.`,
          );
          setRemovingGroups(false);
          if (done.ok) setSelectedGroups([]);
          await mutate();
        }}
      />
      <ConfirmModal
        visible={deleting}
        title={`Delete ${user}?`}
        confirmLabel="Delete"
        confirmPhrase={user}
        warning="Deleting a user also deletes its access keys, password, inline policies and group memberships. This can't be undone."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(() => api(`/api/iam/users/${user}`, { method: "DELETE" }), `User ${user} deleted.`, {
            successPath: "/iam/users",
          });
          setDeleting(false);
          if (done.ok) {
            await invalidate("/api/iam/users");
            router.push("/iam/users");
          }
        }}
      />
    </SpaceBetween>
  );
}
