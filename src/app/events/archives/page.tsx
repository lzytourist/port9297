"use client";

import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { ConsoleLink } from "@/components/ConsoleLink";
import { eventsCrumbs } from "@/components/events";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { formatBytes, formatDate } from "@/lib/format";
import { archiveHref, busHref, busOfArn, retentionLabel, type ArchiveSummary } from "@/lib/events";

export default function ArchivesPage() {
  useBreadcrumbs(eventsCrumbs({ text: "Archives", href: "/events/archives" }));
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<{ archives: ArchiveSummary[] }>("/api/events/archives");
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(data?.archives ?? [], {
    filtering: {
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No archives</b>
            <Box color="inherit">An archive keeps the events from an event bus, so you can replay them later.</Box>
            <Button onClick={() => router.push("/events/archives/create")}>Create archive</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: <Box textAlign="center"><b>No archives match</b></Box>,
    },
    pagination: { pageSize: 50 },
  });
  return (
    <Table
      {...collectionProps}
      variant="full-page"
      loading={isLoading}
      loadingText="Loading archives"
      items={items}
      header={
        <Header
          variant="awsui-h1-sticky"
          counter={data ? `(${data.archives.length})` : undefined}
          description="Archives keep events from an event bus. Replay them to send the events to the bus again."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
              <Button variant="primary" onClick={() => router.push("/events/archives/create")}>
                Create archive
              </Button>
            </SpaceBetween>
          }
        >
          Archives
        </Header>
      }
      filter={<TextFilter {...filterProps} filteringPlaceholder="Find archives" countText={`${filteredItemsCount} matches`} />}
      pagination={<Pagination {...paginationProps} />}
      columnDefinitions={[
        { id: "name", header: "Name", cell: (a) => <ConsoleLink href={archiveHref(a.name)}>{a.name}</ConsoleLink> },
        { id: "source", header: "Source", cell: (a) => <ConsoleLink href={busHref(busOfArn(a.sourceArn))}>{busOfArn(a.sourceArn)}</ConsoleLink> },
        { id: "state", header: "Status", cell: (a) => a.state },
        { id: "retention", header: "Retention period", cell: (a) => retentionLabel(a.retentionDays) },
        { id: "events", header: "Events", cell: (a) => a.eventCount },
        { id: "size", header: "Size", cell: (a) => formatBytes(a.sizeBytes) },
        { id: "created", header: "Creation time", cell: (a) => formatDate(a.createdAt) },
      ]}
    />
  );
}
