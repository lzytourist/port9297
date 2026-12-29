"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Badge from "@cloudscape-design/components/badge";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import {
  cacheHref,
  CacheStatusBadge,
  copyable,
  ecacheCrumbs,
  ElastiCacheTagsTab,
  endpointText,
  refreshElastiCache,
  RespCommandPanel,
} from "@/components/elasticache";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { snapshotFormError, type CacheKind, type ElasticacheResourceItem } from "@/lib/elasticache";
import { formatDate } from "@/lib/format";

export default function CacheDetailPage() {
  return (
    <Suspense>
      <CacheDetailView />
    </Suspense>
  );
}

function CacheDetailView() {
  const params = useSearchParams();
  const kind = (params.get("kind") as CacheKind) || "replication-group";
  const id = params.get("id") ?? "";
  const router = useRouter();
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const { data: cache, isLoading, mutate } = useApi<ElasticacheResourceItem>(
    id ? `/api/elasticache/cache?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}` : null,
    { refreshInterval: (latest) => (latest && ["creating", "modifying", "deleting"].includes(latest.status) ? 1500 : 0) },
  );

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [snapshotting, setSnapshotting] = useState(false);
  const [snapName, setSnapName] = useState("");
  const [modifying, setModifying] = useState(false);
  const [modDesc, setModDesc] = useState("");
  const [modRetention, setModRetention] = useState("0");

  useBreadcrumbs(
    ecacheCrumbs(
      { text: "Caches", href: "/elasticache/caches" },
      { text: cache?.id || id || "Cache", href: cacheHref(kind, id) },
    ),
  );

  if (!id) return <Alert type="warning">No cache ID specified.</Alert>;
  if (isLoading && !cache) return <Box padding="l">Loading cache…</Box>;
  if (!cache) return <Alert type="error">Cache not found.</Alert>;

  const primary = endpointText(cache.primaryEndpoint);
  const reader = endpointText(cache.readerEndpoint);

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description={cache.description || cache.arn}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
            {cache.kind !== "serverless" && (
              <Button
                loading={busy}
                onClick={async () => {
                  setBusy(true);
                  await run(
                    () =>
                      api("/api/elasticache/cache", {
                        method: "PATCH",
                        body: JSON.stringify({ kind: cache.kind, id: cache.id, action: "reboot" }),
                      }),
                    `Reboot initiated for ${cache.id}.`,
                  );
                  setBusy(false);
                  void mutate();
                }}
              >
                Reboot
              </Button>
            )}
            {cache.engine !== "memcached" && (
              <Button
                onClick={() => {
                  setSnapName(`${cache.id}-snap`);
                  setSnapshotting(true);
                }}
              >
                Backup
              </Button>
            )}
            <Button
              onClick={() => {
                setModDesc(cache.description);
                setModRetention(String(cache.snapshotRetentionLimit));
                setModifying(true);
              }}
            >
              Modify
            </Button>
            <Button onClick={() => setConfirmDelete(true)}>Delete</Button>
          </SpaceBetween>
        }
      >
        {cache.id}
      </Header>

      <Container header={<Header variant="h2">Details</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Status">
            <CacheStatusBadge status={cache.status} />
          </Field>
          <Field label="Engine">
            <Badge color="blue">{cache.engine}</Badge> {cache.engineVersion}
          </Field>
          <Field label="Deployment">
            {cache.kind === "serverless" ? "Serverless" : cache.kind === "replication-group" ? "Replication group" : "Node cluster"}
          </Field>
          <Field label="Primary endpoint">{cache.primaryEndpoint ? copyable(primary, "Primary endpoint") : "-"}</Field>
          <Field label="Reader endpoint">{cache.readerEndpoint ? copyable(reader, "Reader endpoint") : "-"}</Field>
          <Field label="ARN">{cache.arn ? copyable(cache.arn, "ARN") : "-"}</Field>
          <Field label="Node type / count">
            {cache.kind === "serverless" ? "Auto-scaled" : `${cache.nodeType || "-"} (${cache.nodeCount} nodes)`}
          </Field>
          <Field label="Automatic failover / Multi-AZ">
            {cache.automaticFailover || "-"} / {cache.multiAz || "-"}
          </Field>
          <Field label="Created">{cache.createdAt ? formatDate(cache.createdAt) : "-"}</Field>
        </ColumnLayout>
      </Container>

      <Tabs
        tabs={[
          {
            id: "runner",
            label: "Command Runner",
            content: <RespCommandPanel cache={cache} />,
          },
          {
            id: "nodes",
            label: `Nodes & Security (${cache.memberClusters.length || cache.nodeCount})`,
            content: (
              <Container header={<Header variant="h2">Member clusters &amp; networking</Header>}>
                <SpaceBetween size="m">
                  <Table
                    variant="embedded"
                    items={cache.memberClusters.map((m, idx) => ({
                      id: m,
                      role: idx === 0 ? "Primary" : "Replica",
                      endpoint: idx === 0 ? primary : reader,
                    }))}
                    columnDefinitions={[
                      { id: "id", header: "Member cluster ID", cell: (m) => m.id },
                      { id: "role", header: "Role", cell: (m) => m.role },
                      { id: "ep", header: "Endpoint", cell: (m) => <Box variant="code">{m.endpoint}</Box> },
                    ]}
                    empty={`Single ${cache.kind} endpoint (${primary}).`}
                  />
                  <ColumnLayout columns={3} variant="text-grid">
                    <Field label="Subnet group">{cache.subnetGroupName || "-"}</Field>
                    <Field label="Security groups">{cache.securityGroupIds.join(", ") || "-"}</Field>
                    <Field label="Snapshot retention">{cache.snapshotRetentionLimit} days</Field>
                  </ColumnLayout>
                </SpaceBetween>
              </Container>
            ),
          },
          {
            id: "tags",
            label: `Tags (${cache.tags.length})`,
            content: <ElastiCacheTagsTab kind={cache.kind} id={cache.id} tags={cache.tags} onSaved={() => void mutate()} />,
          },
        ]}
      />

      {snapshotting && (
        <FormModal
          title={`Create snapshot of ${cache.id}`}
          submitLabel="Create snapshot"
          problem={snapshotFormError({ name: snapName, sourceId: cache.id })}
          onDismiss={() => setSnapshotting(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/elasticache/snapshots", {
                  method: "POST",
                  body: JSON.stringify({ name: snapName, sourceId: cache.id, kind: cache.kind }),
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

      {modifying && (
        <FormModal
          title={`Modify ${cache.id}`}
          submitLabel="Save changes"
          onDismiss={() => setModifying(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/elasticache/cache", {
                  method: "PATCH",
                  body: JSON.stringify({
                    kind: cache.kind,
                    id: cache.id,
                    action: "modify",
                    description: modDesc,
                    snapshotRetentionLimit: Number(modRetention) || 0,
                  }),
                }),
              `Updated ${cache.id}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setModifying(false);
              refreshElastiCache();
              void mutate();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            {cache.kind !== "cache-cluster" && (
              <FormField label="Description">
                <Input value={modDesc} onChange={({ detail }) => setModDesc(detail.value)} />
              </FormField>
            )}
            <FormField label="Snapshot retention limit (days)">
              <Input type="number" value={modRetention} onChange={({ detail }) => setModRetention(detail.value)} />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      <ConfirmModal
        visible={confirmDelete}
        title={`Delete cache ${cache.id}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          const res = await run(
            () =>
              api("/api/elasticache/cache", {
                method: "DELETE",
                body: JSON.stringify({ kind: cache.kind, id: cache.id }),
              }),
            `Deleting cache ${cache.id}.`,
          );
          if (res.ok) {
            refreshElastiCache();
            router.push("/elasticache/caches");
          }
        }}
      >
        This permanently deletes cache <b>{cache.id}</b>.
      </ConfirmModal>
    </SpaceBetween>
  );
}
