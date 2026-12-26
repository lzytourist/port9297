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
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { alarmHref, cwCrumbs, refreshAlarms } from "@/components/cloudwatch";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { parseMuteDuration } from "@/lib/cloudwatch";
import type { MuteRule } from "@/server/services/cloudwatch";

const editHref = (name: string) => `/cloudwatch/alarms/mute-rules/create?edit=${encodeURIComponent(name)}`;

function MuteStatus({ status }: { status: string }) {
  const s = status.toUpperCase();
  return <StatusIndicator type={s === "ACTIVE" ? "warning" : s === "SCHEDULED" ? "pending" : "stopped"}>{s === "ACTIVE" ? "Active (muting)" : s === "SCHEDULED" ? "Scheduled" : s === "EXPIRED" ? "Expired" : status}</StatusIndicator>;
}

export default function MuteRulesPage() {
  useBreadcrumbs(cwCrumbs("mute-rules"));
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ rules: MuteRule[] }>("/api/cloudwatch/mute-rules", { refreshInterval: 30000 });
  const [deleting, setDeleting] = useState(false);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(data?.rules ?? [], {
    filtering: {
      filteringFunction: (r, text) => [r.name, r.description, r.expression, ...r.alarms].some((v) => v.toLowerCase().includes(text.toLowerCase())),
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No mute rules</b>
            <Box color="inherit">A mute rule stops alarm actions during a recurring or one-time window, such as planned maintenance. Alarms still change state.</Box>
            <Button onClick={() => router.push("/cloudwatch/alarms/mute-rules/create")}>Create mute rule</Button>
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
  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        items={items}
        loading={isLoading}
        loadingText="Loading mute rules"
        selectionType="multi"
        trackBy="name"
        ariaLabels={{ itemSelectionLabel: (_, r) => r.name, allItemsSelectionLabel: () => "Select all mute rules", selectionGroupLabel: "Mute rules" }}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.rules.length})` : undefined}
            description="Mute rules suppress alarm actions (notifications, Lambda and EC2 actions) during scheduled windows."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <ButtonDropdown
                  disabled={!selected.length}
                  items={[
                    { id: "edit", text: "Edit", disabled: selected.length !== 1 },
                    { id: "delete", text: "Delete" },
                  ]}
                  onItemClick={({ detail }) => (detail.id === "edit" ? router.push(editHref(selected[0].name)) : setDeleting(true))}
                >
                  Actions
                </ButtonDropdown>
                <Button variant="primary" onClick={() => router.push("/cloudwatch/alarms/mute-rules/create")}>
                  Create mute rule
                </Button>
              </SpaceBetween>
            }
          >
            Mute rules
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find mute rules" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", sortingField: "name", cell: (r) => <ConsoleLink href={editHref(r.name)}>{r.name}</ConsoleLink> },
          { id: "status", header: "Status", sortingField: "status", cell: (r) => <MuteStatus status={r.status} /> },
          { id: "type", header: "Type", sortingField: "type", cell: (r) => (r.type === "one-time" ? "One-time" : "Recurring") },
          { id: "schedule", header: "Schedule", cell: (r) => `${r.expression} (${r.timezone})` },
          { id: "duration", header: "Duration", cell: (r) => { const d = parseMuteDuration(r.duration); return `${d.value} ${d.value === 1 ? d.unit.replace(/s$/, "") : d.unit}`; } },
          {
            id: "alarms",
            header: "Alarms",
            cell: (r) => (
              <SpaceBetween direction="horizontal" size="xs">
                {r.alarms.slice(0, 3).map((a) => (
                  <ConsoleLink key={a} href={alarmHref(a)}>
                    {a}
                  </ConsoleLink>
                ))}
                {r.alarms.length > 3 && <Box>+{r.alarms.length - 3} more</Box>}
              </SpaceBetween>
            ),
          },
          { id: "updated", header: "Last updated", sortingField: "updated", cell: (r) => (r.updated ? formatDate(r.updated) : "-") },
        ]}
      />
      <ConfirmModal
        visible={deleting}
        title={selected.length === 1 ? "Delete mute rule" : `Delete ${selected.length} mute rules`}
        confirmLabel="Delete"
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const names = selected.map((r) => r.name);
          const r = await run(() => api("/api/cloudwatch/mute-rules", { method: "DELETE", body: JSON.stringify({ names }) }), `Successfully deleted ${names.length === 1 ? `mute rule ${names[0]}` : `${names.length} mute rules`}.`);
          setDeleting(false);
          if (r.ok) {
            actions.setSelectedItems([]);
            await refreshAlarms();
          }
        }}
      >
        <Box>The alarms they target take their actions again right away. Delete {selected.length === 1 ? <b>{selected[0]?.name}</b> : `${selected.length} mute rules`}?</Box>
      </ConfirmModal>
    </>
  );
}
