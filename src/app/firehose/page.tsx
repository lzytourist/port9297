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
  firehoseCrumbs,
  firehoseHref,
  KinesisStatusIndicator,
  refreshKinesis,
  s3BucketHref,
  TestFirehoseModal,
} from "@/components/kinesis";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { pollKinesis, streamNameFromArn, type FirehoseSummary } from "@/lib/kinesis";

export default function FirehoseStreamsPage() {
  useBreadcrumbs(firehoseCrumbs());
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ streams: FirehoseSummary[] }>("/api/firehose/streams", {
    refreshInterval: (d) => pollKinesis((d?.streams ?? []).map((s) => s.status)),
  });
  const [testing, setTesting] = useState<FirehoseSummary | null>(null);
  const [deleting, setDeleting] = useState<FirehoseSummary | null>(null);

  const streams = data?.streams ?? [];
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(streams, {
    filtering: {
      filteringFunction: (s, text) => {
        const q = text.toLowerCase();
        return [s.name, s.status, s.sourceType, s.destinationBucketName ?? "", s.prefix ?? ""].some((v) =>
          v.toLowerCase().includes(q),
        );
      },
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No Firehose streams</b>
            <Box color="inherit">
              Deliver Direct PUT, Kinesis Data Streams, or CloudWatch Metric Streams continuously into Amazon S3 — with optional Lambda record transformation.
            </Box>
            <Button onClick={() => router.push("/firehose/create")}>Create Firehose stream</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: (
        <Box textAlign="center">
          <b>No matching Firehose streams</b>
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
                <Button
                  disabled={!selected || selected.status !== "ACTIVE" || selected.sourceType !== "DirectPut"}
                  onClick={() => selected && setTesting(selected)}
                >
                  Test with demo data
                </Button>
                <Button disabled={!selected} onClick={() => selected && setDeleting(selected)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/firehose/create")}>
                  Create Firehose stream
                </Button>
              </SpaceBetween>
            }
          >
            Amazon Data Firehose streams
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find Firehose streams" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Firehose stream name", cell: (s) => <ConsoleLink href={firehoseHref(s.name)}>{s.name}</ConsoleLink> },
          { id: "status", header: "Status", cell: (s) => <KinesisStatusIndicator status={s.status} /> },
          {
            id: "source",
            header: "Source",
            cell: (s) =>
              s.sourceType === "KinesisStreamAsSource" && s.sourceKinesisStreamArn ? (
                <ConsoleLink href={dataStreamHref(streamNameFromArn(s.sourceKinesisStreamArn))}>
                  Kinesis: {streamNameFromArn(s.sourceKinesisStreamArn)}
                </ConsoleLink>
              ) : (
                "Direct PUT"
              ),
          },
          {
            id: "dest",
            header: "Destination",
            cell: (s) =>
              s.destinationBucketName ? (
                <ConsoleLink href={s3BucketHref(s.destinationBucketName)}>s3://{s.destinationBucketName}</ConsoleLink>
              ) : (
                "-"
              ),
          },
          { id: "prefix", header: "Prefix", cell: (s) => s.prefix || "-" },
          { id: "comp", header: "Compression", cell: (s) => s.compressionFormat || "UNCOMPRESSED" },
          { id: "created", header: "Created", cell: (s) => formatDate(s.createdAt) },
        ]}
      />

      {testing && (
        <TestFirehoseModal
          streamName={testing.name}
          bucketName={testing.destinationBucketName}
          prefix={testing.prefix}
          onDismiss={() => setTesting(null)}
          onDone={() => {
            setTesting(null);
            void mutate();
          }}
        />
      )}

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete Firehose stream ${deleting.name}`}
          confirmLabel="Delete"
          confirmPhrase={deleting.name}
          onDismiss={() => setDeleting(null)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/firehose/stream?name=${encodeURIComponent(deleting.name)}`, { method: "DELETE" }),
              `Firehose stream ${deleting.name} deleting.`,
            );
            if (res.ok) {
              setDeleting(null);
              actions.setSelectedItems([]);
              await refreshKinesis();
            }
          }}
        >
          <Box>
            Permanently delete Firehose stream <b>{deleting.name}</b>? Objects already delivered to S3 will remain in the bucket.
          </Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
