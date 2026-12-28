"use client";

import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import {
  dataStreamHref,
  firehoseHref,
  kinesisCrumbs,
  KinesisStatusIndicator,
  s3BucketHref,
} from "@/components/kinesis";
import { useBreadcrumbs } from "@/components/PageChrome";
import { formatDate } from "@/lib/format";
import {
  pollKinesis,
  streamNameFromArn,
  type DataStreamSummary,
  type FirehoseSummary,
} from "@/lib/kinesis";

interface DashboardData {
  dataStreams: DataStreamSummary[];
  firehoseStreams: FirehoseSummary[];
}

export default function KinesisDashboardPage() {
  useBreadcrumbs(kinesisCrumbs());
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<DashboardData>("/api/kinesis/dashboard", {
    refreshInterval: (d) =>
      pollKinesis([...(d?.dataStreams ?? []).map((s) => s.status), ...(d?.firehoseStreams ?? []).map((s) => s.status)]),
  });

  const dataStreams = data?.dataStreams ?? [];
  const firehoseStreams = data?.firehoseStreams ?? [];

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description="Collect, inspect, transform, and continuously deliver real-time streaming data locally."
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button onClick={() => router.push("/firehose/create")}>Create Firehose stream</Button>
            <Button variant="primary" onClick={() => router.push("/kinesis/streams/create")}>
              Create data stream
            </Button>
          </SpaceBetween>
        }
      >
        Amazon Kinesis dashboard
      </Header>

      <Container header={<Header variant="h2">Overview</Header>}>
        <ColumnLayout columns={2} variant="text-grid">
          <div>
            <Box variant="awsui-key-label">Kinesis Data Streams</Box>
            <div>
              <ConsoleLink href="/kinesis/streams">
                <Box variant="awsui-value-large" tagOverride="span">
                  {data ? dataStreams.length : "…"}
                </Box>
              </ConsoleLink>
            </div>
            <Box variant="small" color="text-body-secondary">
              Ingest ordered records into shards, inspect payloads in Data Viewer, connect DynamoDB or Lambda, and register Enhanced Fan-Out consumers.
            </Box>
          </div>
          <div>
            <Box variant="awsui-key-label">Amazon Data Firehose streams</Box>
            <div>
              <ConsoleLink href="/firehose">
                <Box variant="awsui-value-large" tagOverride="span">
                  {data ? firehoseStreams.length : "…"}
                </Box>
              </ConsoleLink>
            </div>
            <Box variant="small" color="text-body-secondary">
              Continuously buffer, optionally transform with AWS Lambda, compress, and deliver Direct PUT, Kinesis, or CloudWatch Metric Streams directly into S3.
            </Box>
          </div>
        </ColumnLayout>
      </Container>

      <Table
        items={dataStreams.slice(0, 10)}
        loading={isLoading}
        trackBy="name"
        header={
          <Header
            variant="h2"
            counter={`(${dataStreams.length})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button onClick={() => router.push("/kinesis/streams")}>View all</Button>
                <Button variant="primary" onClick={() => router.push("/kinesis/streams/create")}>
                  Create data stream
                </Button>
              </SpaceBetween>
            }
          >
            Data streams
          </Header>
        }
        columnDefinitions={[
          { id: "name", header: "Name", cell: (s) => <ConsoleLink href={dataStreamHref(s.name)}>{s.name}</ConsoleLink> },
          { id: "status", header: "Status", cell: (s) => <KinesisStatusIndicator status={s.status} /> },
          { id: "mode", header: "Capacity mode", cell: (s) => (s.mode === "ON_DEMAND" ? "On-demand" : "Provisioned") },
          { id: "shards", header: "Open shards", cell: (s) => (s.openShardCount !== undefined ? String(s.openShardCount) : "-") },
          { id: "retention", header: "Retention", cell: (s) => (s.retentionHours ? `${s.retentionHours} hours` : "-") },
          { id: "created", header: "Created", cell: (s) => formatDate(s.createdAt) },
        ]}
        empty={
          <Box textAlign="center">
            <SpaceBetween size="xs">
              <b>No Kinesis data streams yet</b>
              <Button onClick={() => router.push("/kinesis/streams/create")}>Create data stream</Button>
            </SpaceBetween>
          </Box>
        }
      />

      <Table
        items={firehoseStreams.slice(0, 10)}
        loading={isLoading}
        trackBy="name"
        header={
          <Header
            variant="h2"
            counter={`(${firehoseStreams.length})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button onClick={() => router.push("/firehose")}>View all</Button>
                <Button variant="primary" onClick={() => router.push("/firehose/create")}>
                  Create Firehose stream
                </Button>
              </SpaceBetween>
            }
          >
            Amazon Data Firehose streams
          </Header>
        }
        columnDefinitions={[
          { id: "name", header: "Name", cell: (s) => <ConsoleLink href={firehoseHref(s.name)}>{s.name}</ConsoleLink> },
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
          { id: "comp", header: "Compression", cell: (s) => s.compressionFormat || "UNCOMPRESSED" },
          { id: "created", header: "Created", cell: (s) => formatDate(s.createdAt) },
        ]}
        empty={
          <Box textAlign="center">
            <SpaceBetween size="xs">
              <b>No Firehose streams yet</b>
              <Button onClick={() => router.push("/firehose/create")}>Create Firehose stream</Button>
            </SpaceBetween>
          </Box>
        }
      />
    </SpaceBetween>
  );
}
