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
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { q, refreshAfterDelete, sfnCrumbs, typeLabel } from "@/components/sfn";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { editHref, machineHref, type StateMachineSummary } from "@/lib/sfn";

export default function StateMachinesPage() {
  useBreadcrumbs(sfnCrumbs());
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ stateMachines: StateMachineSummary[] }>("/api/stepfunctions/state-machines");
  const [deleting, setDeleting] = useState(false);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(data?.stateMachines ?? [], {
    filtering: {
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No state machines</b>
            <Box color="inherit">A state machine is a workflow of steps that can call your Lambda functions and other services.</Box>
            <Button onClick={() => router.push("/stepfunctions/create")}>Create state machine</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: <Box textAlign="center"><b>No state machines match</b></Box>,
    },
    pagination: { pageSize: 50 },
    selection: { trackBy: "arn" },
  });
  const selected = collectionProps.selectedItems?.[0];
  return (
    <>
      <Table
        {...collectionProps}
        selectionType="single"
        trackBy="arn"
        variant="full-page"
        loading={isLoading}
        loadingText="Loading state machines"
        items={items}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.stateMachines.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => router.push(machineHref(selected!.arn))}>
                  View details
                </Button>
                <Button disabled={!selected} onClick={() => router.push(editHref(selected!.arn))}>
                  Edit
                </Button>
                <Button disabled={!selected} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={() => router.push("/stepfunctions/create")}>
                  Create state machine
                </Button>
              </SpaceBetween>
            }
          >
            State machines
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Search for state machines" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (m) => <ConsoleLink href={machineHref(m.arn)}>{m.name}</ConsoleLink> },
          { id: "type", header: "Type", cell: (m) => typeLabel(m.type) },
          { id: "created", header: "Creation date", cell: (m) => formatDate(m.createdAt) },
        ]}
      />
      {deleting && selected && (
        <ConfirmModal
          visible
          title="Delete state machine"
          confirmLabel="Delete"
          confirmPhrase="delete"
          onDismiss={() => setDeleting(false)}
          onConfirm={async () => {
            const x = await run(() => api(`/api/stepfunctions/state-machine${q(selected.arn)}`, { method: "DELETE" }), `Deleted state machine ${selected.name}.`);
            setDeleting(false);
            if (x.ok) {
              actions.setSelectedItems([]);
              await refreshAfterDelete();
            }
          }}
        >
          Delete <b>{selected.name}</b>? Running executions are stopped, and its versions and aliases are deleted too.
        </ConfirmModal>
      )}
    </>
  );
}
