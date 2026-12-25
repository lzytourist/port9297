"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { BusSelect, eventsCrumbs, refreshEvents, ruleApi } from "@/components/events";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { DEFAULT_BUS, ruleHref, ruleTypeLabel, scheduleLabel, type RuleSummary } from "@/lib/events";

export default function RulesPage() {
  return (
    <Suspense>
      <Rules />
    </Suspense>
  );
}

function Rules() {
  useBreadcrumbs(eventsCrumbs({ text: "Rules", href: "/events/rules" }));
  const router = useRouter();
  const run = useAction();
  const [bus, setBus] = useState(useSearchParams().get("bus") || DEFAULT_BUS);
  const { data, isLoading, mutate } = useApi<{ rules: RuleSummary[] }>(`/api/events/rules?bus=${encodeURIComponent(bus)}`);
  const [deleting, setDeleting] = useState(false);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(data?.rules ?? [], {
    filtering: {
      empty: (
        <Box textAlign="center" color="inherit">
          <SpaceBetween size="xs">
            <b>No rules</b>
            <Box color="inherit">This event bus has no rules.</Box>
            <Button onClick={() => router.push(`/events/rules/create?bus=${encodeURIComponent(bus)}`)}>Create rule</Button>
          </SpaceBetween>
        </Box>
      ),
      noMatch: <Box textAlign="center"><b>No rules match</b></Box>,
    },
    pagination: { pageSize: 50 },
    selection: { trackBy: "name", keepSelection: true },
  });
  const selected = collectionProps.selectedItems?.[0];
  // Rules an AWS service manages, such as an archive's rule, can't be changed here.
  const locked = !selected || !!selected.managedBy;
  const setState = async (r: RuleSummary, enabled: boolean) => {
    const x = await run(() => api(ruleApi(bus, r.name, "/state"), { method: "PUT", body: JSON.stringify({ enabled }) }), `Rule ${r.name} was ${enabled ? "enabled" : "disabled"}.`);
    if (x.ok) await refreshEvents();
  };
  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="A rule matches events on an event bus, or runs on a schedule, and sends them to targets.">
        Rules
      </Header>
      <FormField label="Event bus" description="Rules belong to one event bus.">
        <div style={{ maxWidth: 480 }}>
          <BusSelect
            ariaLabel="Event bus"
            value={bus}
            onChange={(b) => {
              setBus(b);
              actions.setSelectedItems([]);
            }}
          />
        </div>
      </FormField>
      <Table
        {...collectionProps}
        selectionType="single"
        trackBy="name"
        loading={isLoading}
        loadingText="Loading rules"
        items={items}
        header={
          <Header
            counter={data ? `(${data.rules.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={locked} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button disabled={locked || selected?.state === "DISABLED"} onClick={() => selected && setState(selected, false)}>
                  Disable
                </Button>
                <Button disabled={locked || selected?.state !== "DISABLED"} onClick={() => selected && setState(selected, true)}>
                  Enable
                </Button>
                <Button disabled={locked} onClick={() => selected && router.push(`/events/rules/edit?bus=${encodeURIComponent(bus)}&name=${encodeURIComponent(selected.name)}`)}>
                  Edit
                </Button>
                <Button variant="primary" onClick={() => router.push(`/events/rules/create?bus=${encodeURIComponent(bus)}`)}>
                  Create rule
                </Button>
              </SpaceBetween>
            }
          >
            Rules
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find rules" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (r) => <ConsoleLink href={ruleHref(bus, r.name)}>{r.name}</ConsoleLink> },
          { id: "status", header: "Status", cell: (r) => <StatusIndicator type={r.state === "DISABLED" ? "stopped" : "success"}>{r.state === "DISABLED" ? "Disabled" : "Enabled"}</StatusIndicator> },
          { id: "type", header: "Type", cell: (r) => ruleTypeLabel(r) },
          { id: "schedule", header: "Schedule", cell: (r) => scheduleLabel(r.scheduleExpression) },
          { id: "description", header: "Description", cell: (r) => r.description || "-" },
        ]}
      />
      {deleting && selected && (
        <ConfirmModal
          visible
          title={`Delete rule ${selected.name}?`}
          confirmLabel="Delete"
          confirmPhrase="delete"
          onDismiss={() => setDeleting(false)}
          onConfirm={async () => {
            const x = await run(() => api(ruleApi(bus, selected.name), { method: "DELETE" }), `Rule ${selected.name} was deleted.`);
            if (x.ok) {
              setDeleting(false);
              actions.setSelectedItems([]);
              await refreshEvents();
            }
          }}
        >
          The rule stops sending events to its targets, and its targets are removed. To confirm, type <b>delete</b>.
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
