"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Badge from "@cloudscape-design/components/badge";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { CacheStatusBadge, ecacheCrumbs, refreshElastiCache } from "@/components/elasticache";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import {
  snapshotFormError,
  type CacheSnapshotItem,
  type ElasticacheResourceItem,
} from "@/lib/elasticache";
import { formatDate } from "@/lib/format";

export default function SnapshotsPage() {
  useBreadcrumbs(ecacheCrumbs({ text: "Snapshots", href: "/elasticache/snapshots" }));
  const run = useAction();

  const { data: snapshots = [], isLoading, mutate } = useApi<CacheSnapshotItem[]>("/api/elasticache/snapshots");
  const { data: caches = [] } = useApi<ElasticacheResourceItem[]>("/api/elasticache/caches");
  const eligible = caches.filter((c) => c.engine !== "memcached");

  const [selected, setSelected] = useState<CacheSnapshotItem[]>([]);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [name, setName] = useState("");
  const [sourceKey, setSourceKey] = useState("");

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(snapshots, {
    filtering: {
      filteringFunction: (s, q) =>
        s.name.toLowerCase().includes(q.toLowerCase()) || s.sourceId.toLowerCase().includes(q.toLowerCase()),
    },
    pagination: { pageSize: 20 },
  });
  const active = selected[0];
  const chosenSource = eligible.find((c) => `${c.kind}:${c.id}` === sourceKey);

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        loading={isLoading}
        items={items}
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        trackBy="name"
        header={
          <Header
            variant="h1"
            counter={`(${snapshots.length})`}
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
                    setSourceKey(eligible[0] ? `${eligible[0].kind}:${eligible[0].id}` : "");
                    setCreating(true);
                  }}
                >
                  Create snapshot
                </Button>
              </SpaceBetween>
            }
          >
            Snapshots
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find snapshots"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Snapshot name", cell: (s) => <b>{s.name}</b> },
          { id: "source", header: "Source cache", cell: (s) => s.sourceId || "-" },
          { id: "engine", header: "Engine", cell: (s) => <Badge color="blue">{s.engine || "valkey"}</Badge> },
          { id: "type", header: "Type", cell: (s) => (s.isServerless ? "Serverless" : "Cluster") },
          { id: "status", header: "Status", cell: (s) => <CacheStatusBadge status={s.status} /> },
          { id: "created", header: "Created", cell: (s) => (s.createdAt ? formatDate(s.createdAt) : "-") },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            <b>No snapshots</b>
          </Box>
        }
      />

      {creating && (
        <FormModal
          title="Create snapshot"
          submitLabel="Create"
          problem={snapshotFormError({ name, sourceId: chosenSource?.id ?? "" })}
          onDismiss={() => setCreating(false)}
          onSubmit={async (runModal) => {
            if (!chosenSource) return { ok: false };
            const res = await runModal(
              () =>
                api("/api/elasticache/snapshots", {
                  method: "POST",
                  body: JSON.stringify({ name, sourceId: chosenSource.id, kind: chosenSource.kind }),
                }),
              `Created snapshot ${name.trim()}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setCreating(false);
              refreshElastiCache();
              void mutate();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField label="Snapshot name">
              <Input value={name} onChange={({ detail }) => setName(detail.value)} placeholder="cache-snap-1" />
            </FormField>
            <FormField label="Source cache">
              <Select
                selectedOption={
                  chosenSource ? { label: `${chosenSource.id} (${chosenSource.engine})`, value: sourceKey } : null
                }
                onChange={({ detail }) => setSourceKey(detail.selectedOption.value ?? "")}
                options={eligible.map((c) => ({
                  label: `${c.id} (${c.engine} · ${c.kind})`,
                  value: `${c.kind}:${c.id}`,
                }))}
                placeholder="Select a Valkey or Redis cache"
                empty="No eligible Valkey or Redis caches found."
              />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      <ConfirmModal
        visible={confirmDelete && Boolean(active)}
        title={`Delete snapshot ${active?.name ?? ""}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (!active) return;
          const res = await run(
            () =>
              api("/api/elasticache/snapshots", {
                method: "DELETE",
                body: JSON.stringify({ name: active.name, isServerless: active.isServerless }),
              }),
            `Deleted snapshot ${active.name}.`,
          );
          if (res.ok) {
            setSelected([]);
            setConfirmDelete(false);
            refreshElastiCache();
            void mutate();
          }
        }}
      >
        Delete snapshot <b>{active?.name}</b>?
      </ConfirmModal>
    </SpaceBetween>
  );
}
