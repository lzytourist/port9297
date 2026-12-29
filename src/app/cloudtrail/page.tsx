"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { ctCrumbs, EventDetailModal, trailHref } from "@/components/cloudtrail";
import type { CloudTrailEventItem, TrailSummaryItem } from "@/lib/cloudtrail";
import { formatDate } from "@/lib/format";

interface DashboardPayload {
  counts: { trails: number; activeTrails: number; eventDataStores: number };
  trails: TrailSummaryItem[];
  recentEvents: CloudTrailEventItem[];
}

export default function CloudTrailDashboardPage() {
  useBreadcrumbs(ctCrumbs({ text: "Dashboard", href: "/cloudtrail" }));
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<DashboardPayload>("/api/cloudtrail/dashboard");
  const [inspectEvent, setInspectEvent] = useState<CloudTrailEventItem | null>(null);

  const c = data?.counts;

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description="Audit live API management events across your emulator via Event History, deliver compressed .json.gz trail logs to S3, and manage CloudTrail Lake Event Data Stores."
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
            <Button onClick={() => router.push("/cloudtrail/event-history")}>View event history</Button>
            <Button variant="primary" onClick={() => router.push("/cloudtrail/trails/create")}>
              Create trail
            </Button>
          </SpaceBetween>
        }
      >
        CloudTrail dashboard
      </Header>

      <ColumnLayout columns={3}>
        <Container header={<Header variant="h2">Trails</Header>}>
          <SpaceBetween size="xs">
            <Box variant="awsui-value-large">{c?.trails ?? (isLoading ? "…" : 0)}</Box>
            <Box color="text-body-secondary">{c?.activeTrails ?? 0} actively logging to S3</Box>
            <ConsoleLink href="/cloudtrail/trails">View trails</ConsoleLink>
          </SpaceBetween>
        </Container>
        <Container header={<Header variant="h2">Recent API events</Header>}>
          <SpaceBetween size="xs">
            <Box variant="awsui-value-large">{data?.recentEvents.length ?? (isLoading ? "…" : 0)}</Box>
            <Box color="text-body-secondary">Live LookupEvents history</Box>
            <ConsoleLink href="/cloudtrail/event-history">Open Event history</ConsoleLink>
          </SpaceBetween>
        </Container>
        <Container header={<Header variant="h2">Event data stores</Header>}>
          <SpaceBetween size="xs">
            <Box variant="awsui-value-large">{c?.eventDataStores ?? (isLoading ? "…" : 0)}</Box>
            <Box color="text-body-secondary">CloudTrail Lake stores</Box>
            <ConsoleLink href="/cloudtrail/event-data-stores">View event data stores</ConsoleLink>
          </SpaceBetween>
        </Container>
      </ColumnLayout>

      <Container
        header={
          <Header
            variant="h2"
            counter={`(${data?.trails.length ?? 0})`}
            actions={<ConsoleLink href="/cloudtrail/trails">View all trails</ConsoleLink>}
          >
            Trails
          </Header>
        }
      >
        <Table
          variant="embedded"
          loading={isLoading}
          items={data?.trails ?? []}
          columnDefinitions={[
            { id: "name", header: "Trail name", cell: (t) => <ConsoleLink href={trailHref(t.name)}>{t.name}</ConsoleLink> },
            { id: "status", header: "Status", cell: (t) => <StatusIndicator type={t.isLogging ? "success" : "stopped"}>{t.isLogging ? "Logging" : "Stopped"}</StatusIndicator> },
            { id: "bucket", header: "S3 bucket", cell: (t) => <ConsoleLink href={`/s3/buckets/${encodeURIComponent(t.s3BucketName)}`}>{t.s3BucketName}</ConsoleLink> },
            { id: "multi", header: "Multi-region", cell: (t) => (t.isMultiRegionTrail ? "Yes" : "No") },
            { id: "delivery", header: "Latest delivery", cell: (t) => (t.latestDeliveryTime ? formatDate(t.latestDeliveryTime) : "-") },
          ]}
          empty="No trails yet. Create a trail to deliver .json.gz audit logs to S3."
        />
      </Container>

      <Container
        header={
          <Header
            variant="h2"
            counter={`(${data?.recentEvents.length ?? 0})`}
            actions={<ConsoleLink href="/cloudtrail/event-history">View full Event history</ConsoleLink>}
          >
            Recent management events
          </Header>
        }
      >
        <Table
          variant="embedded"
          loading={isLoading}
          items={data?.recentEvents ?? []}
          columnDefinitions={[
            {
              id: "name",
              header: "Event name",
              cell: (e) => (
                <Button variant="inline-link" onClick={() => setInspectEvent(e)}>
                  {e.eventName}
                </Button>
              ),
            },
            { id: "time", header: "Event time", cell: (e) => (e.eventTime ? formatDate(e.eventTime) : "-") },
            { id: "source", header: "Event source", cell: (e) => e.eventSource },
            { id: "user", header: "User name", cell: (e) => e.username },
            { id: "ro", header: "Read-only", cell: (e) => (e.readOnly ? "true" : "false") },
          ]}
          empty="No recorded management events yet."
        />
      </Container>

      <EventDetailModal event={inspectEvent} onDismiss={() => setInspectEvent(null)} />
    </SpaceBetween>
  );
}
