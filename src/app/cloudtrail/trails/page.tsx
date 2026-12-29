"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { ctCrumbs, refreshCloudTrail, trailHref } from "@/components/cloudtrail";
import { api } from "@/lib/api";
import type { TrailSummaryItem } from "@/lib/cloudtrail";
import { formatDate } from "@/lib/format";

export default function TrailsListPage() {
  useBreadcrumbs(ctCrumbs({ text: "Trails", href: "/cloudtrail/trails" }));
  const router = useRouter();
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const { data: trails = [], isLoading, mutate } = useApi<TrailSummaryItem[]>("/api/cloudtrail/trails");
  const [selected, setSelected] = useState<TrailSummaryItem[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(trails, {
    filtering: {
      filteringFunction: (t, q) =>
        t.name.toLowerCase().includes(q.toLowerCase()) || t.s3BucketName.toLowerCase().includes(q.toLowerCase()),
    },
    pagination: { pageSize: 20 },
  });
  const active = selected[0];

  const toggleLogging = async () => {
    if (!active) return;
    setBusy(true);
    const res = await run(
      () =>
        api("/api/cloudtrail/trail", {
          method: "PATCH",
          body: JSON.stringify({ name: active.name, kind: active.isLogging ? "stop-logging" : "start-logging" }),
        }),
      active.isLogging ? `Stopped logging on ${active.name}.` : `Started logging on ${active.name}.`,
    );
    setBusy(false);
    if (res.ok) {
      refreshCloudTrail();
      void mutate();
    }
  };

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
            counter={`(${trails.length})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button disabled={!active} loading={busy} onClick={() => void toggleLogging()}>
                  {active?.isLogging ? "Stop logging" : "Start logging"}
                </Button>
                <Button disabled={!active} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/cloudtrail/trails/create")}>
                  Create trail
                </Button>
              </SpaceBetween>
            }
          >
            Trails
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find trails"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Trail name", cell: (t) => <ConsoleLink href={trailHref(t.name)}>{t.name}</ConsoleLink> },
          { id: "status", header: "Status", cell: (t) => <StatusIndicator type={t.isLogging ? "success" : "stopped"}>{t.isLogging ? "Logging" : "Stopped"}</StatusIndicator> },
          { id: "bucket", header: "S3 bucket", cell: (t) => <ConsoleLink href={`/s3/buckets/${encodeURIComponent(t.s3BucketName)}`}>{t.s3BucketName}</ConsoleLink> },
          { id: "multi", header: "Multi-region", cell: (t) => (t.isMultiRegionTrail ? "Yes" : "No") },
          { id: "val", header: "Log validation", cell: (t) => (t.logFileValidationEnabled ? "Enabled" : "Disabled") },
          { id: "delivery", header: "Latest delivery", cell: (t) => (t.latestDeliveryTime ? formatDate(t.latestDeliveryTime) : "-") },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No trails</b>
              <Button variant="primary" onClick={() => router.push("/cloudtrail/trails/create")}>
                Create trail
              </Button>
            </SpaceBetween>
          </Box>
        }
      />

      <ConfirmModal
        visible={confirmDelete && Boolean(active)}
        title={`Delete trail ${active?.name ?? ""}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (!active) return;
          const res = await run(
            () => api("/api/cloudtrail/trail", { method: "DELETE", body: JSON.stringify({ name: active.name }) }),
            `Deleted trail ${active.name}.`,
          );
          if (res.ok) {
            setSelected([]);
            setConfirmDelete(false);
            refreshCloudTrail();
            void mutate();
          }
        }}
      >
        Delete CloudTrail trail <b>{active?.name}</b>? Existing log objects in S3 are preserved.
      </ConfirmModal>
    </SpaceBetween>
  );
}
