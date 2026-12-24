"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { usePrincipalBreadcrumbs, UsersPicker, type UserRow, refreshPrincipal } from "@/components/iam-pages";
import { useApi } from "@/components/InstanceProvider";
import { useAction } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { groupHref } from "@/lib/iam";

export default function AddUsersPage() {
  const { group } = useParams<{ group: string }>();
  const href = groupHref(group);
  usePrincipalBreadcrumbs("group", group, { text: "Add users", href: `${href}/add-users` });
  const router = useRouter();
  const run = useAction();
  const { data } = useApi<{ users: { name: string }[] }>(`/api/iam/groups/${group}`);
  const [selected, setSelected] = useState<UserRow[]>([]);
  const [busy, setBusy] = useState(false);

  return (
    <ContentLayout header={<Header variant="h1">Add users to {group}</Header>}>
      <Form
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(href)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={selected.length === 0}
              onClick={async () => {
                setBusy(true);
                const done = await run(
                  () =>
                    api(`/api/iam/groups/${group}/users`, {
                      method: "POST",
                      body: JSON.stringify({ userNames: selected.map((u) => u.name) }),
                    }),
                  selected.length === 1 ? `User ${selected[0].name} added to group.` : `${selected.length} users added to group.`,
                  { successPath: href },
                );
                setBusy(false);
                if (done.ok) {
                  await refreshPrincipal("group", group);
                  router.push(href);
                }
              }}
            >
              Add users
            </Button>
          </SpaceBetween>
        }
      >
        <UsersPicker
          title="Other users in this account"
          selectionType="multi"
          selected={selected}
          onChange={setSelected}
          exclude={data?.users.map((u) => u.name)}
        />
      </Form>
    </ContentLayout>
  );
}
