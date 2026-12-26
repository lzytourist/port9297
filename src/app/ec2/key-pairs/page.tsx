"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ec2Crumbs, TagsModal } from "@/components/ec2";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { KeyPair } from "@/lib/ec2";

export default function KeyPairsPage() {
  useBreadcrumbs(ec2Crumbs("key-pairs"));
  const router = useRouter();
  const run = useAction();
  const [action, setAction] = useState<"delete" | "tags" | null>(null);
  const { data, isLoading, mutate } = useApi<{ keyPairs: KeyPair[] }>("/api/ec2/key-pairs");
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(data?.keyPairs ?? [], {
    filtering: {
      filteringFunction: (k, text) => [k.name, k.id, k.type, k.fingerprint, ...k.tags.flatMap((t) => [t.key, t.value])].some((v) => v.toLowerCase().includes(text.toLowerCase())),
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No key pairs</b>
            <Box color="inherit">You don&apos;t have any key pairs in this Region.</Box>
            <Button onClick={() => router.push("/ec2/key-pairs/create")}>Create key pair</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: <Box textAlign="center" color="inherit"><b>No matches</b></Box>,
    },
    pagination: { pageSize: 25 },
    sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
    selection: { trackBy: "id", keepSelection: false },
  });
  const selected = collectionProps.selectedItems ?? [];
  const refresh = () => Promise.all([invalidate("/api/ec2/key-pairs"), invalidate("/api/ec2/dashboard")]);
  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        loading={isLoading}
        loadingText="Loading key pairs"
        items={items}
        selectionType="multi"
        trackBy="id"
        ariaLabels={{ itemSelectionLabel: (_, k) => k.name, allItemsSelectionLabel: () => "Select all key pairs", selectionGroupLabel: "Key pairs" }}
        resizableColumns
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? (selected.length ? `(${selected.length}/${data.keyPairs.length})` : `(${data.keyPairs.length})`) : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <ButtonDropdown
                  items={[
                    { id: "import", text: "Import key pair" },
                    { id: "tags", text: "Manage tags", disabled: selected.length !== 1 },
                    { id: "delete", text: "Delete", disabled: !selected.length },
                  ]}
                  onItemClick={({ detail }) => (detail.id === "import" ? router.push("/ec2/key-pairs/import") : setAction(detail.id as "delete" | "tags"))}
                >
                  Actions
                </ButtonDropdown>
                <Button variant="primary" onClick={() => router.push("/ec2/key-pairs/create")}>
                  Create key pair
                </Button>
              </SpaceBetween>
            }
          >
            Key pairs
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find key pair by attribute or tag" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", sortingField: "name", cell: (k) => k.name },
          { id: "type", header: "Type", sortingField: "type", cell: (k) => k.type },
          { id: "created", header: "Created", sortingField: "createdAt", cell: (k) => formatDate(k.createdAt) },
          { id: "fingerprint", header: "Fingerprint", cell: (k) => <Box variant="code">{k.fingerprint}</Box> },
          { id: "id", header: "ID", sortingField: "id", cell: (k) => k.id },
        ]}
      />
      <ConfirmModal
        visible={action === "delete"}
        title={selected.length > 1 ? `Delete ${selected.length} key pairs?` : `Delete ${selected[0]?.name ?? ""}?`}
        confirmLabel="Delete"
        confirmPhrase="Delete"
        warning="Deleting a key pair removes its public key from EC2 only. It doesn't delete your private key file, or remove the key from instances that were launched with it."
        onDismiss={() => setAction(null)}
        onConfirm={async () => {
          const names = selected.map((k) => k.name).join(", ");
          const r = await run(() => api("/api/ec2/key-pairs", { method: "DELETE", body: JSON.stringify({ ids: selected.map((k) => k.id) }) }), `Successfully deleted ${names}.`);
          await refresh();
          setAction(null);
          if (r.ok) actions.setSelectedItems([]);
        }}
      >
        <Box>{selected.map((k) => k.name).join(", ")}</Box>
      </ConfirmModal>
      {action === "tags" && selected[0] && <TagsModal resourceId={selected[0].id} tags={selected[0].tags} title="Manage tags" onDismiss={() => setAction(null)} onSaved={refresh} />}
    </>
  );
}
