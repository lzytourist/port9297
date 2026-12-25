"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import CollectionPreferences, { type CollectionPreferencesProps } from "@cloudscape-design/components/collection-preferences";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { keyActionItems, KeyActionModal, kmsCrumbs, KeyState, type KeyAction } from "@/components/kms";
import { useBreadcrumbs } from "@/components/PageChrome";
import { formatDate } from "@/lib/format";
import { keyHref, keyTypeLabel, regionalityLabel, usageLabel, type KeySummary } from "@/lib/kms";

const COLUMNS = [
  { id: "aliases", label: "Aliases", alwaysVisible: true },
  { id: "id", label: "Key ID" },
  { id: "state", label: "Status" },
  { id: "type", label: "Key type" },
  { id: "spec", label: "Key spec" },
  { id: "usage", label: "Key usage" },
  { id: "created", label: "Creation date" },
  { id: "origin", label: "Origin" },
  { id: "regionality", label: "Regionality" },
  { id: "description", label: "Description" },
];
const DEFAULT_VISIBLE = ["aliases", "id", "state", "type", "spec", "usage"];

export default function CustomerKeysPage() {
  useBreadcrumbs(kmsCrumbs());
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<{ keys: KeySummary[] }>("/api/kms/keys");
  const [prefs, setPrefs] = useState<CollectionPreferencesProps.Preferences>({
    pageSize: 25,
    contentDisplay: COLUMNS.map((c) => ({ id: c.id, visible: DEFAULT_VISIBLE.includes(c.id) })),
  });
  const [action, setAction] = useState<KeyAction | null>(null);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection((data?.keys ?? []).map((k) => ({ ...k, alias: k.aliases[0] ?? "" })), {
    filtering: {
      // Alias, key ID, key type, regionality and tags, ignoring case.
      filteringFunction: (k, text) => {
        const q = text.toLowerCase();
        return [...k.aliases, k.id, keyTypeLabel(k.keySpec), regionalityLabel(k), ...k.tags.flatMap((t) => [t.key, t.value])].some((v) => v.toLowerCase().includes(q));
      },
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No customer managed keys</b>
            <Box color="inherit">You don&apos;t have any customer managed keys in this Region.</Box>
            <Button onClick={() => router.push("/kms/create")}>Create key</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: <Box textAlign="center" color="inherit"><b>No matches</b></Box>,
    },
    pagination: { pageSize: prefs.pageSize },
    sorting: { defaultState: { sortingColumn: { sortingField: "alias" } } },
    selection: { trackBy: "id", keepSelection: false },
  });
  const selected = collectionProps.selectedItems ?? [];
  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        loading={isLoading}
        loadingText="Loading keys"
        items={items}
        selectionType="multi"
        trackBy="id"
        ariaLabels={{ itemSelectionLabel: (_, k) => k.aliases[0] ?? k.id, allItemsSelectionLabel: () => "Select all keys", selectionGroupLabel: "Keys" }}
        resizableColumns
        columnDisplay={prefs.contentDisplay}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? (selected.length ? `(${selected.length}/${data.keys.length})` : `(${data.keys.length})`) : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <ButtonDropdown
                  disabled={!selected.length}
                  items={[...keyActionItems(selected), { id: "tags", text: "Add or edit tags", disabled: selected.length !== 1 || selected[0].state === "PendingDeletion" }]}
                  onItemClick={({ detail }) => (detail.id === "tags" ? router.push(keyHref(selected[0].id, "tags")) : setAction(detail.id as KeyAction))}
                >
                  Key actions
                </ButtonDropdown>
                <Button variant="primary" onClick={() => router.push("/kms/create")}>
                  Create key
                </Button>
              </SpaceBetween>
            }
          >
            Customer managed keys
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Filter keys by alias, key ID, key type, Regionality or tag" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        preferences={
          <CollectionPreferences
            title="Preferences"
            confirmLabel="Confirm"
            cancelLabel="Cancel"
            preferences={prefs}
            pageSizePreference={{ title: "Page size", options: [10, 25, 50, 100].map((n) => ({ value: n, label: `${n} keys` })) }}
            contentDisplayPreference={{ title: "Column preferences", options: COLUMNS }}
            onConfirm={({ detail }) => setPrefs(detail)}
          />
        }
        columnDefinitions={[
          {
            id: "aliases",
            header: "Aliases",
            sortingField: "alias",
            cell: (k) => (
              <ConsoleLink href={keyHref(k.id)}>
                {k.aliases[0]?.replace(/^alias\//, "") ?? "-"}
                {k.aliases.length > 1 ? ` (+${k.aliases.length - 1} more)` : ""}
              </ConsoleLink>
            ),
          },
          { id: "id", header: "Key ID", sortingField: "id", cell: (k) => <ConsoleLink href={keyHref(k.id)}>{k.id}</ConsoleLink> },
          { id: "state", header: "Status", sortingField: "state", cell: (k) => <KeyState state={k.state} /> },
          { id: "type", header: "Key type", sortingComparator: (a, b) => keyTypeLabel(a.keySpec).localeCompare(keyTypeLabel(b.keySpec)), cell: (k) => keyTypeLabel(k.keySpec) },
          { id: "spec", header: "Key spec", cell: (k) => k.keySpec },
          { id: "usage", header: "Key usage", cell: (k) => usageLabel(k.keyUsage) },
          { id: "created", header: "Creation date", sortingField: "createdAt", cell: (k) => formatDate(k.createdAt) },
          { id: "origin", header: "Origin", cell: (k) => (k.origin === "EXTERNAL" ? "External" : "AWS KMS") },
          { id: "regionality", header: "Regionality", cell: (k) => (k.multiRegion ? `Multi-Region ${k.multiRegionType === "REPLICA" ? "replica" : "primary"}` : "Single-Region") },
          { id: "description", header: "Description", cell: (k) => k.description || "-" },
        ]}
      />
      {action && (
        <KeyActionModal
          action={action}
          keys={selected}
          onDismiss={() => setAction(null)}
          onDone={() => {
            setAction(null);
            actions.setSelectedItems([]);
          }}
        />
      )}
    </>
  );
}
