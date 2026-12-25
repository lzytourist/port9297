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
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { DeleteTopicModal, topicCrumbs } from "@/components/sns";
import { topicHref, type TopicSummary } from "@/lib/sns";

export default function TopicsPage() {
  useBreadcrumbs(topicCrumbs());
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<{ topics: TopicSummary[] }>("/api/sns/topics");
  const [deleting, setDeleting] = useState(false);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(data?.topics ?? [], {
    filtering: {
      filteringFunction: (t, text) => t.name.toLowerCase().includes(text.toLowerCase()) || t.arn.toLowerCase().includes(text.toLowerCase()),
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No topics</b>
            <Box color="inherit">To get started, create a topic.</Box>
            <Button onClick={() => router.push("/sns/create-topic")}>Create topic</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: <Box textAlign="center" color="inherit"><b>No topics match</b></Box>,
    },
    pagination: { pageSize: 50 },
    sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
    selection: { trackBy: "arn", keepSelection: true },
  });
  const selected = collectionProps.selectedItems?.[0];
  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        selectionType="single"
        trackBy="arn"
        loading={isLoading}
        loadingText="Loading topics"
        items={items}
        resizableColumns
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.topics.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => selected && router.push(`${topicHref(selected.name)}/edit`)}>
                  Edit
                </Button>
                <Button disabled={!selected} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button disabled={!selected} onClick={() => selected && router.push(`/sns/topics/${encodeURIComponent(selected.name)}/publish`)}>
                  Publish message
                </Button>
                <Button variant="primary" onClick={() => router.push("/sns/create-topic")}>
                  Create topic
                </Button>
              </SpaceBetween>
            }
          >
            Topics
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Search" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", sortingField: "name", cell: (t) => <ConsoleLink href={topicHref(t.name)}>{t.name}</ConsoleLink> },
          { id: "type", header: "Type", sortingField: "type", cell: (t) => (t.type === "fifo" ? "FIFO" : "Standard") },
          { id: "arn", header: "ARN", sortingField: "arn", cell: (t) => t.arn },
        ]}
      />
      {deleting && selected && (
        <DeleteTopicModal
          topic={selected}
          onDismiss={() => setDeleting(false)}
          onDeleted={() => {
            setDeleting(false);
            actions.setSelectedItems([]);
            void mutate();
          }}
        />
      )}
    </>
  );
}
