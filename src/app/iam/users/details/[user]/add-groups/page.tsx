"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { GroupsPicker, usePrincipalBreadcrumbs, type GroupRow, refreshPrincipal } from "@/components/iam-pages";
import { useApi } from "@/components/InstanceProvider";
import { useAction } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { userHref } from "@/lib/iam";

export default function AddUserToGroupsPage() {
  const { user } = useParams<{ user: string }>();
  const href = userHref(user);
  usePrincipalBreadcrumbs("user", user, { text: "Add user to groups", href: `${href}/add-groups` });
  const router = useRouter();
  const run = useAction();
  const { data } = useApi<{ groups: string[] }>(`/api/iam/users/${user}`);
  const [selected, setSelected] = useState<GroupRow[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <ContentLayout header={<Header variant="h1">Add user to groups</Header>}>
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
                    api(`/api/iam/users/${user}/groups`, {
                      method: "POST",
                      body: JSON.stringify({ groups: selected.map((g) => g.name) }),
                    }),
                  `User ${user} added to ${selected.length === 1 ? "group" : "groups"}.`,
                  { successPath: href },
                );
                setBusy(false);
                if (done.ok) {
                  await refreshPrincipal("user", user);
                  router.push(href);
                }
              }}
            >
              Add user to group(s)
            </Button>
          </SpaceBetween>
        }
      >
        <GroupsPicker title="User groups" selected={selected} onChange={setSelected} exclude={data?.groups} allowCreate />
      </Form>
    </ContentLayout>
  );
}
