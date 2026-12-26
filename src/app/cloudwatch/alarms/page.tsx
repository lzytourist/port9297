"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { alarmHref, AlarmStateIndicator, cwCrumbs, editHref, encodeState, refreshAlarms } from "@/components/cloudwatch";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { STATE_LABELS, TYPE_LABELS } from "@/lib/cloudwatch";
import type { AlarmSummary, MuteRule } from "@/server/services/cloudwatch";

const STATE_OPTIONS = [{ value: "", label: "Any state" }, ...["ALARM", "OK", "INSUFFICIENT_DATA"].map((s) => ({ value: s, label: STATE_LABELS[s] }))];
const TYPE_OPTIONS = [{ value: "", label: "Any type" }, ...Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label }))];
const ACTION_OPTIONS = [
  { value: "", label: "Any actions status" },
  { value: "enabled", label: "Actions enabled" },
  { value: "disabled", label: "Actions disabled" },
];

function AllAlarms() {
  const router = useRouter();
  const params = useSearchParams();
  const initialState = params.get("state") ?? "";
  useBreadcrumbs(cwCrumbs(initialState === "ALARM" ? "in-alarm" : "alarms"));
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ alarms: AlarmSummary[] }>("/api/cloudwatch/alarms", { refreshInterval: 15000 });
  const { data: mutes } = useApi<{ rules: MuteRule[] }>("/api/cloudwatch/mute-rules");
  const [state, setState] = useState(initialState);
  const [type, setType] = useState("");
  const [actionsStatus, setActionsStatus] = useState("");
  const [deleting, setDeleting] = useState(false);
  const muted = new Set((mutes?.rules ?? []).filter((r) => r.status === "ACTIVE").flatMap((r) => r.alarms));
  const filtered = (data?.alarms ?? []).filter((a) => (!state || a.state === state) && (!type || a.type === type) && (!actionsStatus || (actionsStatus === "enabled") === a.actionsEnabled));
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(filtered, {
    filtering: {
      filteringFunction: (a, text) => [a.name, a.conditions, a.description, a.type].some((v) => v.toLowerCase().includes(text.toLowerCase())),
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No alarms</b>
            <Box color="inherit">{data?.alarms.length ? "No alarms match the filters." : "You don't have any alarms in this Region."}</Box>
            {!data?.alarms.length && <Button onClick={() => router.push("/cloudwatch/alarms/create")}>Create alarm</Button>}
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
  const one = selected.length === 1 ? selected[0] : null;
  const setActions = async (enabled: boolean) => {
    const names = selected.map((a) => a.name);
    const r = await run(() => api("/api/cloudwatch/alarms", { method: "PUT", body: JSON.stringify({ names, actionsEnabled: enabled }) }), `${enabled ? "Enabled" : "Disabled"} actions for ${names.length === 1 ? names[0] : `${names.length} alarms`}.`);
    if (r.ok) await refreshAlarms();
  };
  // Composite alarms can only use metric or composite alarms as children (not log alarms).
  const childOk = selected.length > 0 && selected.every((a) => a.type !== "LogAlarm");
  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        loading={isLoading}
        loadingText="Loading alarms"
        items={items}
        selectionType="multi"
        trackBy="name"
        resizableColumns
        ariaLabels={{ itemSelectionLabel: (_, a) => a.name, allItemsSelectionLabel: () => "Select all alarms", selectionGroupLabel: "Alarms" }}
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? (selected.length ? `(${selected.length}/${filtered.length})` : `(${filtered.length})`) : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!childOk} onClick={() => router.push(`/cloudwatch/alarms/create-composite?alarms=${encodeState(selected.map((a) => a.name))}`)}>
                  Create composite alarm
                </Button>
                <ButtonDropdown
                  disabled={!selected.length}
                  items={[
                    { id: "edit", text: "Edit", disabled: !one },
                    { id: "copy", text: "Copy", disabled: !one },
                    { id: "delete", text: "Delete" },
                    { id: "enable", text: "Enable actions", disabled: selected.every((a) => a.actionsEnabled) },
                    { id: "disable", text: "Disable actions", disabled: selected.every((a) => !a.actionsEnabled) },
                    { id: "mute", text: "Create mute rule" },
                  ]}
                  onItemClick={({ detail }) => {
                    if (detail.id === "edit") router.push(editHref(one!));
                    else if (detail.id === "copy") router.push(editHref(one!, true));
                    else if (detail.id === "delete") setDeleting(true);
                    else if (detail.id === "enable") void setActions(true);
                    else if (detail.id === "disable") void setActions(false);
                    else if (detail.id === "mute") router.push(`/cloudwatch/alarms/mute-rules/create?alarms=${encodeState(selected.map((a) => a.name))}`);
                  }}
                >
                  Actions
                </ButtonDropdown>
                <ButtonDropdown
                  variant="primary"
                  mainAction={{ text: "Create alarm", onClick: () => router.push("/cloudwatch/alarms/create") }}
                  items={[
                    { id: "metric", text: "Create metric alarm" },
                    { id: "log", text: "Create log alarm" },
                  ]}
                  onItemClick={({ detail }) => router.push(detail.id === "log" ? "/cloudwatch/alarms/create-log" : "/cloudwatch/alarms/create")}
                  ariaLabel="More create options"
                />
              </SpaceBetween>
            }
          >
            Alarms
          </Header>
        }
        filter={
          <SpaceBetween direction="horizontal" size="xs">
            <div style={{ minWidth: 280 }}>
              <TextFilter {...filterProps} filteringPlaceholder="Search" countText={`${filteredItemsCount} matches`} />
            </div>
            <Select selectedOption={STATE_OPTIONS.find((o) => o.value === state)!} options={STATE_OPTIONS} onChange={({ detail }) => setState(detail.selectedOption.value!)} ariaLabel="Alarm state" />
            <Select selectedOption={TYPE_OPTIONS.find((o) => o.value === type)!} options={TYPE_OPTIONS} onChange={({ detail }) => setType(detail.selectedOption.value!)} ariaLabel="Alarm type" />
            <Select selectedOption={ACTION_OPTIONS.find((o) => o.value === actionsStatus)!} options={ACTION_OPTIONS} onChange={({ detail }) => setActionsStatus(detail.selectedOption.value!)} ariaLabel="Actions status" />
          </SpaceBetween>
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", sortingField: "name", cell: (a) => <ConsoleLink href={alarmHref(a.name)}>{a.name}</ConsoleLink> },
          { id: "state", header: "State", sortingField: "state", cell: (a) => (
            <SpaceBetween direction="horizontal" size="xxs">
              <AlarmStateIndicator state={a.state} />
              {muted.has(a.name) && <Box color="text-body-secondary" fontSize="body-s">(muted)</Box>}
            </SpaceBetween>
          ) },
          { id: "updated", header: "Last state update (UTC)", sortingField: "stateUpdated", cell: (a) => (a.stateUpdated ? formatDate(a.stateUpdated) : "-") },
          { id: "conditions", header: "Conditions", cell: (a) => a.conditions || "-" },
          { id: "type", header: "Type", sortingField: "type", cell: (a) => TYPE_LABELS[a.type] },
          { id: "actions", header: "Actions", cell: (a) => (a.actionsEnabled ? (a.hasActions ? "Actions enabled" : "No actions") : "Actions disabled") },
        ]}
      />
      <ConfirmModal
        visible={deleting}
        title={selected.length === 1 ? "Delete alarm" : `Delete ${selected.length} alarms`}
        confirmLabel="Delete"
        confirmPhrase="delete"
        warning="A composite alarm that uses one of these alarms in its rule must be deleted or changed first."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const names = selected.map((a) => a.name);
          const r = await run(() => api("/api/cloudwatch/alarms", { method: "DELETE", body: JSON.stringify({ names }) }), `Successfully deleted ${names.length === 1 ? names[0] : `${names.length} alarms`}.`);
          setDeleting(false);
          if (r.ok) {
            actions.setSelectedItems([]);
            await refreshAlarms();
          }
        }}
      >
        <Box>Are you sure you want to delete {selected.length === 1 ? <b>{selected[0].name}</b> : `these ${selected.length} alarms`}? To confirm, type <i>delete</i>.</Box>
      </ConfirmModal>
    </>
  );
}

export default function AlarmsPage() {
  return (
    <Suspense>
      <AllAlarms />
    </Suspense>
  );
}
