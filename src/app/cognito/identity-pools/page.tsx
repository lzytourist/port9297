"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { cognitoCrumbs, identityPoolHref, refreshCognito } from "@/components/cognito";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { identityPoolFormError, type IdentityPoolSummary, type UserPoolDetails, type UserPoolSummary } from "@/lib/cognito";

export default function IdentityPoolsPage() {
  useBreadcrumbs(cognitoCrumbs({ text: "Identity pools", href: "/cognito/identity-pools" }));
  const router = useRouter();
  const run = useAction();
  const { data: pools = [], isLoading, mutate } = useApi<IdentityPoolSummary[]>("/api/cognito/identity-pools");
  const { data: userPools = [] } = useApi<UserPoolSummary[]>("/api/cognito/user-pools");
  const [selected, setSelected] = useState<IdentityPoolSummary[]>([]);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [name, setName] = useState("");
  const [allowGuest, setAllowGuest] = useState(true);
  const [autoRoles, setAutoRoles] = useState(true);
  const [userPoolId, setUserPoolId] = useState("");
  const [clientId, setClientId] = useState("");

  const { data: poolDetail } = useApi<UserPoolDetails>(
    creating && userPoolId ? `/api/cognito/user-pool?id=${encodeURIComponent(userPoolId)}` : null,
  );

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(pools, {
    filtering: { filteringFunction: (p, q) => p.name.toLowerCase().includes(q.toLowerCase()) || p.id.toLowerCase().includes(q.toLowerCase()) },
    pagination: { pageSize: 20 },
  });
  const active = selected[0];

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        loading={isLoading}
        items={items}
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        trackBy="id"
        header={
          <Header
            variant="h1"
            counter={`(${pools.length})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button disabled={!active} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    setName("");
                    setUserPoolId("");
                    setClientId("");
                    setCreating(true);
                  }}
                >
                  Create identity pool
                </Button>
              </SpaceBetween>
            }
          >
            Identity pools
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find identity pools"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Identity pool name", cell: (p) => <ConsoleLink href={identityPoolHref(p.id)}>{p.name}</ConsoleLink> },
          { id: "id", header: "Identity pool ID", cell: (p) => p.id },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            <b>No identity pools</b>
          </Box>
        }
      />

      {creating && (
        <FormModal
          title="Create identity pool"
          submitLabel="Create"
          size="large"
          problem={identityPoolFormError({ name })}
          onDismiss={() => setCreating(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api<{ id: string }>("/api/cognito/identity-pools", {
                  method: "POST",
                  body: JSON.stringify({
                    name,
                    allowUnauthenticated: allowGuest,
                    userPoolId: userPoolId || undefined,
                    clientId: userPoolId ? clientId || undefined : undefined,
                    autoCreateRoles: autoRoles,
                    tags: [],
                  }),
                }),
              `Created identity pool ${name.trim()}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setCreating(false);
              refreshCognito();
              router.push(identityPoolHref(res.value.id));
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField label="Identity pool name">
              <Input value={name} onChange={({ detail }) => setName(detail.value)} placeholder="my_identity_pool" />
            </FormField>
            <Checkbox checked={allowGuest} onChange={({ detail }) => setAllowGuest(detail.checked)}>
              Allow guest (unauthenticated) access
            </Checkbox>
            <FormField label="Authentication provider: user pool - optional">
              <Select
                selectedOption={userPoolId ? { label: userPools.find((p) => p.id === userPoolId)?.name ?? userPoolId, value: userPoolId } : { label: "None", value: "" }}
                onChange={({ detail }) => {
                  setUserPoolId(detail.selectedOption.value ?? "");
                  setClientId("");
                }}
                options={[{ label: "None", value: "" }, ...userPools.map((p) => ({ label: p.name, value: p.id, description: p.id }))]}
              />
            </FormField>
            {userPoolId && (
              <FormField label="App client">
                <Select
                  selectedOption={clientId ? { label: poolDetail?.clients.find((c) => c.clientId === clientId)?.clientName ?? clientId, value: clientId } : null}
                  onChange={({ detail }) => setClientId(detail.selectedOption.value ?? "")}
                  options={(poolDetail?.clients ?? []).map((c) => ({ label: c.clientName, value: c.clientId, description: c.clientId }))}
                  placeholder="Select an app client"
                />
              </FormField>
            )}
            <Checkbox checked={autoRoles} onChange={({ detail }) => setAutoRoles(detail.checked)}>
              Automatically create the authenticated and guest IAM roles (required before credentials can be issued)
            </Checkbox>
          </SpaceBetween>
        </FormModal>
      )}

      <ConfirmModal
        visible={confirmDelete && Boolean(active)}
        title={`Delete identity pool ${active?.name ?? ""}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (!active) return;
          const res = await run(
            () => api("/api/cognito/identity-pool", { method: "DELETE", body: JSON.stringify({ id: active.id }) }),
            `Deleted identity pool ${active.name}.`,
          );
          if (res.ok) {
            setSelected([]);
            setConfirmDelete(false);
            refreshCognito();
            void mutate();
          }
        }}
      >
        This permanently deletes identity pool <b>{active?.name}</b>.
      </ConfirmModal>
    </SpaceBetween>
  );
}
