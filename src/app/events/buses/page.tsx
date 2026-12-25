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
import { eventsCrumbs, refreshEvents, useBuses } from "@/components/events";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { busHref, DEFAULT_BUS, type BusSummary } from "@/lib/events";

export default function EventBusesPage() {
  useBreadcrumbs(eventsCrumbs({ text: "Event buses", href: "/events/buses" }));
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useBuses();
  const [deleting, setDeleting] = useState<BusSummary | null>(null);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(data?.buses ?? [], {
    filtering: { noMatch: <Box textAlign="center"><b>No event buses match</b></Box> },
    pagination: { pageSize: 50 },
    selection: { trackBy: "name", keepSelection: true },
  });
  const selected = collectionProps.selectedItems?.[0];
  return (
    <>
      <Table
        {...collectionProps}
        selectionType="single"
        trackBy="name"
        variant="full-page"
        loading={isLoading}
        loadingText="Loading event buses"
        items={items}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.buses.length})` : undefined}
            description="An event bus receives events and sends the ones that match a rule to that rule's targets. Every account has a default event bus."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected || selected.name === DEFAULT_BUS} onClick={() => setDeleting(selected!)}>
                  Delete
                </Button>
                <Button onClick={() => router.push("/events/send")}>Send events</Button>
                <Button variant="primary" onClick={() => router.push("/events/buses/create")}>
                  Create event bus
                </Button>
              </SpaceBetween>
            }
          >
            Event buses
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find event buses" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (b) => <ConsoleLink href={busHref(b.name)}>{b.name}</ConsoleLink> },
          { id: "description", header: "Description", cell: (b) => b.description || "-" },
          { id: "arn", header: "ARN", cell: (b) => b.arn },
          { id: "created", header: "Created", cell: (b) => formatDate(b.createdAt) },
        ]}
      />
      {deleting && (
        <ConfirmModal
          visible
          title={`Delete event bus ${deleting.name}?`}
          confirmLabel="Delete"
          confirmPhrase="delete"
          onDismiss={() => setDeleting(null)}
          onConfirm={async () => {
            const r = await run(() => api(`/api/events/bus?name=${encodeURIComponent(deleting.name)}`, { method: "DELETE" }), `Event bus ${deleting.name} was deleted.`);
            if (r.ok) {
              setDeleting(null);
              await refreshEvents();
            }
          }}
        >
          Events sent to this bus will fail. You must delete the bus&apos;s rules first. To confirm, type <b>delete</b>.
        </ConfirmModal>
      )}
    </>
  );
}
