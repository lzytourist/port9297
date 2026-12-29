"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { copyable, ctCrumbs, refreshCloudTrail } from "@/components/cloudtrail";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { eventDataStoreFormError, type EventDataStoreItem } from "@/lib/cloudtrail";
import { formatDate } from "@/lib/format";

export default function EventDataStoresPage() {
  useBreadcrumbs(ctCrumbs({ text: "Event data stores", href: "/cloudtrail/event-data-stores" }));
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const { data: stores = [], isLoading, mutate } = useApi<EventDataStoreItem[]>("/api/cloudtrail/event-data-stores");
  const [selected, setSelected] = useState<EventDataStoreItem[]>([]);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [name, setName] = useState("");
  const [retention, setRetention] = useState("90");
  const [multiRegion, setMultiRegion] = useState(true);
  const [termProt, setTermProt] = useState(false);

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(stores, {
    filtering: { filteringFunction: (s, q) => s.name.toLowerCase().includes(q.toLowerCase()) || s.id.toLowerCase().includes(q.toLowerCase()) },
    pagination: { pageSize: 20 },
  });
  const active = selected[0];

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        loading={isLoading}
        items={items}
        selectionType="single"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        trackBy="arn"
        header={
          <Header
            variant="h1"
            counter={`(${stores.length})`}
            description="Manage CloudTrail Lake event data stores for immutable management event retention."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button
                  disabled={!active}
                  loading={busy}
                  onClick={async () => {
                    if (!active) return;
                    const ingesting = active.status !== "ENABLED";
                    setBusy(true);
                    await run(
                      () =>
                        api("/api/cloudtrail/event-data-stores", {
                          method: "PATCH",
                          body: JSON.stringify({ arn: active.arn, ingesting }),
                        }),
                      ingesting ? `Started ingestion for ${active.name}.` : `Stopped ingestion for ${active.name}.`,
                    );
                    setBusy(false);
                    void mutate();
                  }}
                >
                  {active?.status === "ENABLED" ? "Stop ingestion" : "Start ingestion"}
                </Button>
                <Button disabled={!active} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    setName("");
                    setRetention("90");
                    setCreating(true);
                  }}
                >
                  Create event data store
                </Button>
              </SpaceBetween>
            }
          >
            Event data stores
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find event data stores"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (s) => <b>{s.name}</b> },
          { id: "id", header: "ID", cell: (s) => copyable(s.id, "Event data store ID") },
          {
            id: "status",
            header: "Status",
            cell: (s) => (
              <StatusIndicator type={s.status === "ENABLED" ? "success" : "stopped"}>{s.status}</StatusIndicator>
            ),
          },
          { id: "ret", header: "Retention (days)", cell: (s) => s.retentionPeriod },
          { id: "multi", header: "Multi-region", cell: (s) => (s.multiRegionEnabled ? "Yes" : "No") },
          { id: "created", header: "Created", cell: (s) => (s.createdTimestamp ? formatDate(s.createdTimestamp) : "-") },
        ]}
        empty={<Box textAlign="center">No event data stores.</Box>}
      />

      {creating && (
        <FormModal
          title="Create event data store"
          submitLabel="Create"
          problem={eventDataStoreFormError({ name, retentionPeriod: Number(retention) })}
          onDismiss={() => setCreating(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/cloudtrail/event-data-stores", {
                  method: "POST",
                  body: JSON.stringify({
                    name,
                    retentionPeriod: Number(retention),
                    multiRegionEnabled: multiRegion,
                    terminationProtectionEnabled: termProt,
                  }),
                }),
              `Created event data store ${name.trim()}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setCreating(false);
              refreshCloudTrail();
              void mutate();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField label="Name">
              <Input value={name} onChange={({ detail }) => setName(detail.value)} placeholder="audit-lake-store" />
            </FormField>
            <FormField label="Retention period (7–3653 days)">
              <Input type="number" value={retention} onChange={({ detail }) => setRetention(detail.value)} />
            </FormField>
            <Checkbox checked={multiRegion} onChange={({ detail }) => setMultiRegion(detail.checked)}>
              Include all regions
            </Checkbox>
            <Checkbox checked={termProt} onChange={({ detail }) => setTermProt(detail.checked)}>
              Enable termination protection
            </Checkbox>
          </SpaceBetween>
        </FormModal>
      )}

      <ConfirmModal
        visible={confirmDelete && Boolean(active)}
        title={`Delete event data store ${active?.name ?? ""}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (!active) return;
          const res = await run(
            () =>
              api("/api/cloudtrail/event-data-stores", {
                method: "DELETE",
                body: JSON.stringify({ arn: active.arn }),
              }),
            `Deleted event data store ${active.name}.`,
          );
          if (res.ok) {
            setSelected([]);
            setConfirmDelete(false);
            refreshCloudTrail();
            void mutate();
          }
        }}
      >
        Delete event data store <b>{active?.name}</b>?
      </ConfirmModal>
    </SpaceBetween>
  );
}
