"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { DeleteQueueModal, PurgeQueueModal, queueCrumbs } from "@/components/sqs";
import { formatDate } from "@/lib/format";
import { queueHref, type QueueSummary } from "@/lib/sqs";

export default function QueuesPage() {
  useBreadcrumbs(queueCrumbs());
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<{ queues: QueueSummary[] }>("/api/sqs/queues", { refreshInterval: 10_000 });
  const [modal, setModal] = useState<"delete" | "purge" | null>(null);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(data?.queues ?? [], {
    filtering: {
      filteringFunction: (q, text) => q.name.toLowerCase().startsWith(text.toLowerCase()),
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No queues</b>
            <Box color="inherit">You don&apos;t have any queues in this Region.</Box>
            <Button onClick={() => router.push("/sqs/create")}>Create queue</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: <Box textAlign="center" color="inherit"><b>No queues match this prefix</b></Box>,
    },
    pagination: { pageSize: 50 },
    sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
    selection: { trackBy: "name", keepSelection: true },
  });
  const selected = collectionProps.selectedItems?.[0];
  const go = (page: string) => selected && router.push(`/sqs/queues/${encodeURIComponent(selected.name)}/${page}`);
  const done = () => {
    setModal(null);
    void mutate();
  };
  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        selectionType="single"
        trackBy="name"
        loading={isLoading}
        loadingText="Loading queues"
        items={items}
        resizableColumns
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.queues.length})` : undefined}
            description="Queues hold messages until a consumer receives and deletes them."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => go("edit")}>
                  Edit
                </Button>
                <Button disabled={!selected} onClick={() => setModal("delete")}>
                  Delete
                </Button>
                <ButtonDropdown
                  disabled={!selected}
                  items={[
                    { id: "send-receive", text: "Send and receive messages" },
                    { id: "purge", text: "Purge" },
                    { id: "redrive", text: "Start DLQ redrive" },
                    { id: "lambda-trigger", text: "Configure Lambda function trigger" },
                    { id: "subscribe", text: "Subscribe to Amazon SNS topic" },
                  ]}
                  onItemClick={({ detail }) => (detail.id === "purge" ? setModal("purge") : go(detail.id))}
                >
                  Actions
                </ButtonDropdown>
                <Button variant="primary" onClick={() => router.push("/sqs/create")}>
                  Create queue
                </Button>
              </SpaceBetween>
            }
          >
            Queues
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Search queues by prefix" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", sortingField: "name", cell: (q) => <ConsoleLink href={queueHref(q.name)}>{q.name}</ConsoleLink> },
          { id: "type", header: "Type", sortingField: "type", cell: (q) => (q.type === "fifo" ? "FIFO" : "Standard") },
          { id: "created", header: "Created", sortingField: "createdAt", cell: (q) => formatDate(q.createdAt) },
          { id: "available", header: "Messages available", sortingField: "available", cell: (q) => q.available },
          { id: "inFlight", header: "Messages in flight", sortingField: "inFlight", cell: (q) => q.inFlight },
          { id: "encryption", header: "Encryption", sortingField: "encryption", cell: (q) => q.encryption },
          { id: "dedup", header: "Content-based deduplication", cell: (q) => (q.type === "fifo" ? (q.contentBasedDeduplication ? "Enabled" : "Disabled") : "-") },
        ]}
      />
      {modal === "delete" && selected && (
        <DeleteQueueModal
          queue={selected}
          onDismiss={() => setModal(null)}
          onDeleted={() => {
            actions.setSelectedItems([]);
            done();
          }}
        />
      )}
      {modal === "purge" && selected && <PurgeQueueModal queue={selected} onDismiss={() => setModal(null)} onDone={done} />}
    </>
  );
}
