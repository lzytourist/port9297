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
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { cwCrumbs, streamHref } from "@/components/cloudwatch";
import { StreamState } from "@/components/cloudwatch-streams";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { OUTPUT_FORMATS } from "@/lib/cloudwatch";
import type { MetricStream } from "@/server/services/cloudwatch";

export default function StreamsPage() {
  useBreadcrumbs(cwCrumbs("streams"));
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ streams: MetricStream[] }>("/api/cloudwatch/streams");
  const [deleting, setDeleting] = useState(false);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(data?.streams ?? [], {
    filtering: {
      filteringFunction: (s, t) => [s.name, s.firehoseArn, s.state].some((v) => v.toLowerCase().includes(t.toLowerCase())),
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No metric streams</b>
            <Box color="inherit">A metric stream continuously sends metrics to a Firehose stream, for example to deliver them to S3 or a monitoring partner.</Box>
            <Button onClick={() => router.push("/cloudwatch/metrics/streams/create")}>Create metric stream</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: <Box textAlign="center" color="inherit"><b>No matches</b></Box>,
    },
    pagination: { pageSize: 25 },
    sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
    selection: { trackBy: "name", keepSelection: false },
  });
  const selected = collectionProps.selectedItems ?? [];
  const act = async (action: "start" | "stop" | "delete") => {
    const names = selected.map((s) => s.name);
    const verb = { start: "Started", stop: "Stopped", delete: "Deleted" }[action];
    const r = await run(() => api("/api/cloudwatch/streams", { method: "PUT", body: JSON.stringify({ names, action }) }), `${verb} ${names.length === 1 ? names[0] : `${names.length} metric streams`}.`);
    if (r.ok) {
      actions.setSelectedItems([]);
      await Promise.all([mutate(), invalidate("/api/cloudwatch/stream"), invalidate("/api/cloudwatch/overview")]);
    }
  };
  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        items={items}
        loading={isLoading}
        loadingText="Loading metric streams"
        selectionType="multi"
        trackBy="name"
        ariaLabels={{ itemSelectionLabel: (_, s) => s.name, allItemsSelectionLabel: () => "Select all streams", selectionGroupLabel: "Metric streams" }}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.streams.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <ButtonDropdown
                  disabled={!selected.length}
                  items={[
                    { id: "edit", text: "Edit", disabled: selected.length !== 1 },
                    { id: "start", text: "Start", disabled: selected.every((s) => s.state === "running") },
                    { id: "stop", text: "Stop", disabled: selected.every((s) => s.state === "stopped") },
                    { id: "delete", text: "Delete" },
                  ]}
                  onItemClick={({ detail }) => {
                    if (detail.id === "edit") router.push(`/cloudwatch/metrics/streams/create?edit=${encodeURIComponent(selected[0].name)}`);
                    else if (detail.id === "delete") setDeleting(true);
                    else void act(detail.id as "start" | "stop");
                  }}
                >
                  Actions
                </ButtonDropdown>
                <Button variant="primary" onClick={() => router.push("/cloudwatch/metrics/streams/create")}>
                  Create metric stream
                </Button>
              </SpaceBetween>
            }
          >
            Metric streams
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find metric streams" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", sortingField: "name", cell: (s) => <ConsoleLink href={streamHref(s.name)}>{s.name}</ConsoleLink> },
          { id: "state", header: "State", sortingField: "state", cell: (s) => <StreamState state={s.state} /> },
          { id: "dest", header: "Destination", cell: (s) => s.firehoseArn.split("/").pop() },
          { id: "format", header: "Output format", cell: (s) => OUTPUT_FORMATS.find((f) => f.value === s.outputFormat)?.label ?? s.outputFormat },
          { id: "created", header: "Created", sortingField: "created", cell: (s) => (s.created ? formatDate(s.created) : "-") },
          { id: "updated", header: "Last updated", sortingField: "updated", cell: (s) => (s.updated ? formatDate(s.updated) : "-") },
        ]}
      />
      <ConfirmModal
        visible={deleting}
        title={selected.length === 1 ? "Delete metric stream" : `Delete ${selected.length} metric streams`}
        confirmLabel="Delete"
        confirmPhrase="delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          await act("delete");
          setDeleting(false);
        }}
      >
        <Box>Delete {selected.length === 1 ? <b>{selected[0]?.name}</b> : `${selected.length} metric streams`}? The Firehose stream isn&apos;t deleted. To confirm, type <i>delete</i>.</Box>
      </ConfirmModal>
    </>
  );
}
