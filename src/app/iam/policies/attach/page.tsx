"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { policyHref, type PrincipalKind } from "@/lib/iam";

interface Entity {
  kind: PrincipalKind;
  name: string;
}

const TYPE: Record<PrincipalKind, string> = { user: "User", group: "Group", role: "Role" };

function AttachPolicy() {
  const arn = useSearchParams().get("arn") ?? "";
  const href = policyHref(arn);
  const router = useRouter();
  const run = useAction();
  const { data: policy } = useApi<{ name: string; attachedTo: { type: string; name: string }[] }>(
    `/api/iam/policy?arn=${encodeURIComponent(arn)}`,
  );
  const { data: users } = useApi<{ users: { name: string }[] }>("/api/iam/users");
  const { data: groups } = useApi<{ groups: { name: string }[] }>("/api/iam/groups");
  const { data: roles } = useApi<{ roles: { name: string }[] }>("/api/iam/roles");
  const [selected, setSelected] = useState<Entity[]>([]);
  const [busy, setBusy] = useState(false);
  const name = policy?.name ?? arn.split("/").pop() ?? "policy";
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "Policies", href: "/iam/policies" },
    { text: name, href },
    { text: "Attach", href: `/iam/policies/attach?arn=${encodeURIComponent(arn)}` },
  ]);
  const attached = new Set(policy?.attachedTo.map((e) => `${e.type}/${e.name}`));
  const entities: Entity[] = [
    ...(users?.users ?? []).map((u) => ({ kind: "user" as const, name: u.name })),
    ...(groups?.groups ?? []).map((g) => ({ kind: "group" as const, name: g.name })),
    ...(roles?.roles ?? []).map((r) => ({ kind: "role" as const, name: r.name })),
  ].filter((e) => !attached.has(`${TYPE[e.kind]}/${e.name}`));
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(entities, {
    filtering: { fields: ["name"] },
    pagination: { pageSize: 20 },
    sorting: {},
  });

  return (
    <ContentLayout header={<Header variant="h1">Attach {name}</Header>}>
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
                    api(`/api/iam/policy/entities?arn=${encodeURIComponent(arn)}`, {
                      method: "POST",
                      body: JSON.stringify({ entities: selected }),
                    }),
                  `Policy ${name} attached.`,
                  { successPath: "/iam/policies/details" },
                );
                setBusy(false);
                if (done.ok) {
          await invalidate(`/api/iam/policy`);
          router.push(href);
        }
              }}
            >
              Attach policy
            </Button>
          </SpaceBetween>
        }
      >
        <Table
          {...collectionProps}
          loading={!users || !groups || !roles}
          loadingText="Loading identities"
          items={items}
          trackBy={(e) => `${e.kind}/${e.name}`}
          selectionType="multi"
          selectedItems={selected}
          onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
          header={<Header counter={`(${entities.length})`}>IAM entities</Header>}
          filter={<TextFilter {...filterProps} filteringPlaceholder="Filter entities" countText={`${filteredItemsCount} matches`} />}
          pagination={<Pagination {...paginationProps} />}
          columnDefinitions={[
            { id: "name", header: "Entity name", cell: (e) => e.name },
            { id: "type", header: "Entity type", cell: (e) => TYPE[e.kind] },
          ]}
          empty={
            <Box textAlign="center" color="inherit">
              No resources to display
            </Box>
          }
        />
      </Form>
    </ContentLayout>
  );
}

export default function AttachPolicyPage() {
  return (
    <Suspense>
      <AttachPolicy />
    </Suspense>
  );
}
