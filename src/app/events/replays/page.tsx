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
import { eventsCrumbs, ReplayStatus } from "@/components/events";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { formatDate } from "@/lib/format";
import { archiveHref, nameOfArn, replayHref, type ReplaySummary } from "@/lib/events";

export default function ReplaysPage() {
  useBreadcrumbs(eventsCrumbs({ text: "Replays", href: "/events/replays" }));
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<{ replays: ReplaySummary[] }>("/api/events/replays", { refreshInterval: (d?: { replays: ReplaySummary[] }) => (d?.replays.some((r) => ["STARTING", "RUNNING", "CANCELLING"].includes(r.state)) ? 2000 : 0) });
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(data?.replays ?? [], {
    filtering: {
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No replays</b>
            <Box color="inherit">A replay sends archived events to their event bus again.</Box>
            <Button onClick={() => router.push("/events/replays/start")}>Start new replay</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: <Box textAlign="center"><b>No replays match</b></Box>,
    },
    pagination: { pageSize: 50 },
  });
  return (
    <Table
      {...collectionProps}
      variant="full-page"
      loading={isLoading}
      loadingText="Loading replays"
      items={items}
      header={
        <Header
          variant="awsui-h1-sticky"
          counter={data ? `(${data.replays.length})` : undefined}
          description="A replay sends the events from an archive, within a time frame, back to the event bus they came from."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
              <Button variant="primary" onClick={() => router.push("/events/replays/start")}>
                Start new replay
              </Button>
            </SpaceBetween>
          }
        >
          Replays
        </Header>
      }
      filter={<TextFilter {...filterProps} filteringPlaceholder="Find replays" countText={`${filteredItemsCount} matches`} />}
      pagination={<Pagination {...paginationProps} />}
      columnDefinitions={[
        { id: "name", header: "Name", cell: (r) => <ConsoleLink href={replayHref(r.name)}>{r.name}</ConsoleLink> },
        { id: "state", header: "Status", cell: (r) => <ReplayStatus state={r.state} /> },
        { id: "archive", header: "Source", cell: (r) => <ConsoleLink href={archiveHref(nameOfArn(r.archiveArn))}>{nameOfArn(r.archiveArn)}</ConsoleLink> },
        { id: "start", header: "Replay start time", cell: (r) => formatDate(r.replayStart) },
        { id: "end", header: "Replay end time", cell: (r) => formatDate(r.replayEnd) },
      ]}
    />
  );
}
