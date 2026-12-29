"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Badge from "@cloudscape-design/components/badge";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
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
import { cacheHref, CacheStatusBadge, ecacheCrumbs, endpointText, refreshElastiCache } from "@/components/elasticache";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { snapshotFormError, type ElasticacheResourceItem } from "@/lib/elasticache";

export default function ElastiCacheListPage() {
  useBreadcrumbs(ecacheCrumbs({ text: "Caches", href: "/elasticache/caches" }));
  const router = useRouter();
  const run = useAction();

  const { data: caches = [], isLoading, mutate } = useApi<ElasticacheResourceItem[]>("/api/elasticache/caches", {
    refreshInterval: (latest) => (latest?.some((c) => c.status === "creating" || c.status === "deleting") ? 1500 : 0),
  });
  const [selected, setSelected] = useState<ElasticacheResourceItem[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [snapshotting, setSnapshotting] = useState(false);
  const [snapName, setSnapName] = useState("");

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(caches, {
    filtering: {
      filteringFunction: (c, q) => {
        const s = q.toLowerCase();
        return c.id.toLowerCase().includes(s) || c.engine.toLowerCase().includes(s) || c.status.toLowerCase().includes(s);
      },
    },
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
        trackBy="arn"
        header={
          <Header
            variant="h1"
            counter={`(${caches.length})`}
            description="Valkey, Redis OSS, Serverless, and Memcached caches."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button
                  disabled={!active || active.engine === "memcached"}
                  onClick={() => {
                    if (active) {
                      router.push(`/elasticache/command-runner?kind=${encodeURIComponent(active.kind)}&id=${encodeURIComponent(active.id)}`);
                    }
                  }}
                >
                  Command Runner
                </Button>
                <Button
                  disabled={!active || active.engine === "memcached"}
                  onClick={() => {
                    if (active) {
                      setSnapName(`${active.id}-snap`);
                      setSnapshotting(true);
                    }
                  }}
                >
                  Backup
                </Button>
                <Button disabled={!active} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/elasticache/caches/create")}>
                  Create cache
                </Button>
              </SpaceBetween>
            }
          >
            Caches
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find caches by name, engine, or status"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "id", header: "Name", cell: (c) => <ConsoleLink href={cacheHref(c.kind, c.id)}>{c.id}</ConsoleLink> },
          { id: "engine", header: "Engine", cell: (c) => <Badge color="blue">{c.engine}</Badge> },
          {
            id: "mode",
            header: "Mode",
            cell: (c) => (c.kind === "serverless" ? "Serverless" : c.kind === "replication-group" ? "Replication group" : "Node cluster"),
          },
          { id: "status", header: "Status", cell: (c) => <CacheStatusBadge status={c.status} /> },
          { id: "nodes", header: "Nodes / Type", cell: (c) => (c.kind === "serverless" ? "Auto-scaled" : `${c.nodeCount} × ${c.nodeType || "-"}`) },
          { id: "primary", header: "Primary endpoint", cell: (c) => <Box variant="code">{endpointText(c.primaryEndpoint)}</Box> },
          { id: "reader", header: "Reader endpoint", cell: (c) => <Box variant="code">{endpointText(c.readerEndpoint)}</Box> },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No caches</b>
              <Button variant="primary" onClick={() => router.push("/elasticache/caches/create")}>
                Create cache
              </Button>
            </SpaceBetween>
          </Box>
        }
      />

      {snapshotting && active && (
        <FormModal
          title={`Create snapshot of ${active.id}`}
          submitLabel="Create snapshot"
          problem={snapshotFormError({ name: snapName, sourceId: active.id })}
          onDismiss={() => setSnapshotting(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/elasticache/snapshots", {
                  method: "POST",
                  body: JSON.stringify({ name: snapName, sourceId: active.id, kind: active.kind }),
                }),
              `Created snapshot ${snapName.trim()}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setSnapshotting(false);
              refreshElastiCache();
            }
            return res;
          }}
        >
          <FormField label="Snapshot name">
            <Input value={snapName} onChange={({ detail }) => setSnapName(detail.value)} />
          </FormField>
        </FormModal>
      )}

      <ConfirmModal
        visible={confirmDelete && Boolean(active)}
        title={`Delete cache ${active?.id ?? ""}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (!active) return;
          const res = await run(
            () =>
              api("/api/elasticache/cache", {
                method: "DELETE",
                body: JSON.stringify({ kind: active.kind, id: active.id }),
              }),
            `Deleting cache ${active.id}.`,
          );
          if (res.ok) {
            setSelected([]);
            setConfirmDelete(false);
            refreshElastiCache();
            void mutate();
          }
        }}
      >
        This permanently deletes cache <b>{active?.id}</b>.
      </ConfirmModal>
    </SpaceBetween>
  );
}
