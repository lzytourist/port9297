"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import RetentionSelect from "@/components/RetentionSelect";
import { api } from "@/lib/api";
import { formatBytes, formatDate } from "@/lib/format";
import { groupHref, logGroupNameError, retentionLabel } from "@/lib/logs";

interface GroupRow {
  name: string;
  retentionDays?: number;
  storedBytes?: number;
  createdAt?: string;
}

export default function LogGroupsPage() {
  useBreadcrumbs([
    { text: "CloudWatch Logs", href: "/logs/groups" },
    { text: "Log groups", href: "/logs/groups" },
  ]);
  const router = useRouter();
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ groups: GroupRow[] }>("/api/logs/groups");
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(
    data?.groups ?? [],
    {
      filtering: {
        empty: (
          <Box textAlign="center" color="inherit">
            <SpaceBetween size="xs">
              <b>No log groups</b>
              <Box variant="p" color="inherit">
                Lambda creates a log group for each function the first time it runs.
              </Box>
            </SpaceBetween>
          </Box>
        ),
        noMatch: (
          <Box textAlign="center" color="inherit">
            <b>No log groups match the filter.</b>
          </Box>
        ),
      },
      pagination: { pageSize: 20 },
      sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
      selection: {},
    },
  );
  const selected = collectionProps.selectedItems?.[0];

  return (
    <>
      <Table
        {...collectionProps}
        variant="full-page"
        loading={isLoading}
        loadingText="Loading log groups"
        items={items}
        trackBy="name"
        selectionType="single"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={data ? `(${data.groups.length})` : undefined}
            description="A log group holds the log streams of one application or function."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => setDeleting(true)}>
                  Delete
                </Button>
                <Button onClick={() => router.push("/logs/insights")}>View in Logs Insights</Button>
                <Button variant="primary" onClick={() => setCreating(true)}>
                  Create log group
                </Button>
              </SpaceBetween>
            }
          >
            Log groups
          </Header>
        }
        filter={
          <TextFilter {...filterProps} filteringPlaceholder="Find log groups" countText={`${filteredItemsCount} matches`} />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "name",
            header: "Log group",
            sortingField: "name",
            cell: (g) => <ConsoleLink href={groupHref(g.name)}>{g.name}</ConsoleLink>,
          },
          { id: "retention", header: "Retention", cell: (g) => retentionLabel(g.retentionDays) },
          { id: "stored", header: "Stored bytes", cell: (g) => formatBytes(g.storedBytes ?? 0) },
          { id: "created", header: "Creation time", sortingField: "createdAt", cell: (g) => formatDate(g.createdAt) },
        ]}
      />
      {creating && (
        <CreateGroupModal
          onDismiss={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            void mutate();
          }}
        />
      )}
      <ConfirmModal
        visible={deleting && !!selected}
        title="Delete log group"
        confirmLabel="Delete"
        confirmPhrase="delete"
        warning="All log streams and events in this group are deleted. This can't be undone."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const name = selected!.name;
          await run(
            () => api(`/api/logs/group?name=${encodeURIComponent(name)}`, { method: "DELETE" }),
            `Deleted log group "${name}".`,
          );
          setDeleting(false);
          actions.setSelectedItems([]);
          await mutate();
        }}
      >
        <Box>
          Delete <b>{selected?.name}</b>?
        </Box>
      </ConfirmModal>
    </>
  );
}

function CreateGroupModal({ onDismiss, onCreated }: { onDismiss: () => void; onCreated: () => void }) {
  const run = useAction();
  const [name, setName] = useState("");
  const [retention, setRetention] = useState(0);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const error = logGroupNameError(name);

  async function create() {
    setTouched(true);
    if (error) return;
    setBusy(true);
    const done = await run(
      () => api("/api/logs/groups", { method: "POST", body: JSON.stringify({ name, retentionDays: retention || undefined }) }),
      `Created log group "${name}".`,
      { inlineError: true },
    );
    setBusy(false);
    if (done.ok) onCreated();
    else setFailure(done.error);
  }

  return (
    <Modal
      visible
      header="Create log group"
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={create}>
              Create
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <FormField
          label="Log group name"
          constraintText="Letters, numbers and . - _ / #. Names like /my-app/production help keep groups organized."
          errorText={touched ? error : undefined}
        >
          <Input value={name} placeholder="/my-app/production" autoFocus onChange={({ detail }) => setName(detail.value)} />
        </FormField>
        <FormField label="Retention setting" description="How long to keep log events.">
          <RetentionSelect value={retention} onChange={setRetention} />
        </FormField>
        <ActionErrorAlert error={failure} />
      </SpaceBetween>
    </Modal>
  );
}
