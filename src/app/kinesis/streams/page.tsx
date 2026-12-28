"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import {
  dataStreamHref,
  kinesisCrumbs,
  KinesisStatusIndicator,
  PutStreamRecordsModal,
  refreshKinesis,
} from "@/components/kinesis";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { pollKinesis, type DataStreamSummary } from "@/lib/kinesis";

export default function DataStreamsPage() {
  useBreadcrumbs(kinesisCrumbs("streams"));
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ streams: DataStreamSummary[] }>("/api/kinesis/streams", {
    refreshInterval: (d) => pollKinesis((d?.streams ?? []).map((s) => s.status)),
  });
  const [putting, setPutting] = useState<DataStreamSummary | null>(null);
  const [deleting, setDeleting] = useState<DataStreamSummary | null>(null);

  const streams = data?.streams ?? [];
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(streams, {
    filtering: {
      filteringFunction: (s, text) => {
        const q = text.toLowerCase();
        return [s.name, s.status, s.mode, s.arn].some((v) => v.toLowerCase().includes(q));
      },
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No data streams</b>
            <Box color="inherit">Create a Kinesis data stream to ingest, inspect, and process real-time records.</Box>
            <Button onClick={() => router.push("/kinesis/streams/create")}>Create data stream</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: (
        <Box textAlign="center">
          <b>No matching data streams</b>
        </Box>
      ),
    },
    pagination: { pageSize: 25 },
    selection: { trackBy: "name" },
  });

  const selected = collectionProps.selectedItems?.[0] ?? null;

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        variant="full-page"
        items={items}
        loading={isLoading}
        selectionType="single"
        trackBy="name"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${streams.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected || selected.status !== "ACTIVE"} onClick={() => selected && setPutting(selected)}>
                  Put records
                </Button>
                <Button disabled={!selected} onClick={() => selected && setDeleting(selected)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/kinesis/streams/create")}>
                  Create data stream
                </Button>
              </SpaceBetween>
            }
          >
            Data streams
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find data streams" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Data stream name", cell: (s) => <ConsoleLink href={dataStreamHref(s.name)}>{s.name}</ConsoleLink> },
          { id: "status", header: "Status", cell: (s) => <KinesisStatusIndicator status={s.status} /> },
          { id: "mode", header: "Capacity mode", cell: (s) => (s.mode === "ON_DEMAND" ? "On-demand" : "Provisioned") },
          { id: "shards", header: "Open shards", cell: (s) => (s.openShardCount !== undefined ? String(s.openShardCount) : "-") },
          {
            id: "retention",
            header: "Data retention",
            cell: (s) => (s.retentionHours ? (s.retentionHours % 24 === 0 ? `${s.retentionHours / 24} day(s)` : `${s.retentionHours} hours`) : "-"),
          },
          { id: "enc", header: "Encryption", cell: (s) => (s.encryptionType === "KMS" ? "KMS" : "None") },
          { id: "consumers", header: "Consumers", cell: (s) => (s.consumerCount !== undefined ? String(s.consumerCount) : "-") },
          { id: "created", header: "Created", cell: (s) => formatDate(s.createdAt) },
        ]}
      />

      {putting && (
        <PutStreamRecordsModal
          streamName={putting.name}
          onDismiss={() => setPutting(null)}
          onDone={() => {
            setPutting(null);
            void mutate();
          }}
        />
      )}

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete data stream ${deleting.name}`}
          confirmLabel="Delete"
          confirmPhrase={deleting.name}
          onDismiss={() => setDeleting(null)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/kinesis/stream?name=${encodeURIComponent(deleting.name)}`, { method: "DELETE" }),
              `Data stream ${deleting.name} deleting.`,
            );
            if (res.ok) {
              setDeleting(null);
              actions.setSelectedItems([]);
              await refreshKinesis();
            }
          }}
        >
          <Box>
            Permanently delete data stream <b>{deleting.name}</b> and deregister any Enhanced Fan-Out consumers?
          </Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
