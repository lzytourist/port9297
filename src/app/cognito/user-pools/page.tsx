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
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { cognitoCrumbs, refreshCognito, userPoolHref } from "@/components/cognito";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { userPoolFormError, type TagPair, type UserPoolSummary } from "@/lib/cognito";
import { formatDate } from "@/lib/format";

export default function UserPoolsPage() {
  useBreadcrumbs(cognitoCrumbs({ text: "User pools", href: "/cognito/user-pools" }));
  const router = useRouter();
  const run = useAction();
  const { data: pools = [], isLoading, mutate } = useApi<UserPoolSummary[]>("/api/cognito/user-pools");
  const [selected, setSelected] = useState<UserPoolSummary[]>([]);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [name, setName] = useState("");
  const [autoVerify, setAutoVerify] = useState(true);
  const [tags, setTags] = useState<TagPair[]>([]);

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
                    setTags([]);
                    setCreating(true);
                  }}
                >
                  Create user pool
                </Button>
              </SpaceBetween>
            }
          >
            User pools
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find user pools"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "User pool name", cell: (p) => <ConsoleLink href={userPoolHref(p.id)}>{p.name}</ConsoleLink> },
          { id: "id", header: "User pool ID", cell: (p) => p.id },
          { id: "created", header: "Created", cell: (p) => (p.createdAt ? formatDate(p.createdAt) : "-") },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No user pools</b>
              <Button variant="primary" onClick={() => setCreating(true)}>
                Create user pool
              </Button>
            </SpaceBetween>
          </Box>
        }
      />

      {creating && (
        <FormModal
          title="Create user pool"
          submitLabel="Create"
          problem={userPoolFormError({ name })}
          onDismiss={() => setCreating(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api<{ id: string }>("/api/cognito/user-pools", {
                  method: "POST",
                  body: JSON.stringify({ name, autoVerifyEmail: autoVerify, tags: tags.filter((t) => t.key.trim()) }),
                }),
              `Created user pool ${name.trim()}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setCreating(false);
              refreshCognito();
              router.push(userPoolHref(res.value.id));
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField label="User pool name">
              <Input value={name} onChange={({ detail }) => setName(detail.value)} placeholder="my-users" />
            </FormField>
            <Checkbox checked={autoVerify} onChange={({ detail }) => setAutoVerify(detail.checked)}>
              Automatically verify email addresses
            </Checkbox>
            <S3TagsEditor tags={tags} onChange={setTags} max={50} />
          </SpaceBetween>
        </FormModal>
      )}

      <ConfirmModal
        visible={confirmDelete && Boolean(active)}
        title={`Delete user pool ${active?.name ?? ""}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (!active) return;
          const res = await run(
            () => api("/api/cognito/user-pool", { method: "DELETE", body: JSON.stringify({ id: active.id }) }),
            `Deleted user pool ${active.name}.`,
          );
          if (res.ok) {
            setSelected([]);
            setConfirmDelete(false);
            refreshCognito();
            void mutate();
          }
        }}
      >
        This permanently deletes user pool <b>{active?.name}</b> and all of its users.
      </ConfirmModal>
    </SpaceBetween>
  );
}
