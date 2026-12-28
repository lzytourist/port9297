"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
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
import { copyable, paramGroupHref, rdsCrumbs } from "@/components/rds";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import type { DbParameter, ParameterGroupSummary } from "@/lib/rds";

export default function ParameterGroupDetailPage() {
  return (
    <Suspense>
      <ParameterGroupDetailView />
    </Suspense>
  );
}

function ParameterGroupDetailView() {
  const params = useSearchParams();
  const kind = params.get("kind") === "cluster" ? "cluster" : "instance";
  const name = params.get("name") ?? "";
  const run = useAction();

  const { data, error, isLoading, mutate } = useApi<{ group: ParameterGroupSummary; parameters: DbParameter[]; truncated: boolean }>(
    name ? `/api/rds/parameter-groups?kind=${kind}&name=${encodeURIComponent(name)}` : null,
  );

  useBreadcrumbs(rdsCrumbs("parameter-groups", { text: name || "Group", href: paramGroupHref(kind, name) }));

  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);

  const parameters = data?.parameters ?? [];
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(parameters, {
    filtering: {
      filteringFunction: (p, text) => {
        const q = text.toLowerCase();
        return [p.name, p.value, p.description, p.source, p.allowedValues ?? ""].some((v) => v.toLowerCase().includes(q));
      },
      empty: <Box textAlign="center">No parameters returned for this group.</Box>,
      noMatch: <Box textAlign="center">No matching parameters.</Box>,
    },
    pagination: { pageSize: 25 },
  });

  if (isLoading) return <StatusIndicator type="loading">Loading parameter group</StatusIndicator>;
  if (error || !data) {
    return (
      <Alert type="error" header="Couldn't load the parameter group">
        {error?.message}
      </Alert>
    );
  }

  const { group } = data;
  const changed = Object.entries(drafts)
    .map(([pName, value]) => {
      const orig = parameters.find((p) => p.name === pName);
      if (!orig || orig.value === value) return null;
      return {
        name: pName,
        value,
        applyMethod: (orig.applyType === "dynamic" ? "immediate" : "pending-reboot") as "immediate" | "pending-reboot",
      };
    })
    .filter((x): x is { name: string; value: string; applyMethod: "immediate" | "pending-reboot" } => Boolean(x));

  async function saveChanges() {
    if (!changed.length) {
      setEditing(false);
      return;
    }
    setSaving(true);
    const res = await run(
      () =>
        api("/api/rds/parameter-groups", {
          method: "PUT",
          body: JSON.stringify({ action: "modify", kind, name: group.name, parameters: changed }),
        }),
      `Saved ${changed.length} parameter change(s) in ${group.name}.`,
    );
    setSaving(false);
    if (res.ok) {
      setEditing(false);
      setDrafts({});
      await mutate();
    }
  }

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            {!group.isDefault && !editing && (
              <>
                <Button onClick={() => setResetOpen(true)}>Reset</Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    setDrafts({});
                    setEditing(true);
                  }}
                >
                  Edit
                </Button>
              </>
            )}
            {editing && (
              <>
                <Button
                  onClick={() => {
                    setEditing(false);
                    setDrafts({});
                  }}
                >
                  Cancel
                </Button>
                <Button variant="primary" loading={saving} disabled={!changed.length} onClick={saveChanges}>
                  Save changes ({changed.length})
                </Button>
              </>
            )}
          </SpaceBetween>
        }
      >
        {group.name}
      </Header>

      <Container header={<Header variant="h2">Details</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="Type">{group.kind === "cluster" ? "DB cluster parameter group" : "DB parameter group"}</Field>
          <Field label="Family">{group.family}</Field>
          <Field label="Description">{group.description || "-"}</Field>
          <Field label="ARN">{copyable(group.arn)}</Field>
        </ColumnLayout>
      </Container>

      {group.isDefault && (
        <Alert type="info">
          Default parameter groups are read-only. Create a custom parameter group to edit parameter values.
        </Alert>
      )}

      <Table
        {...collectionProps}
        items={items}
        trackBy="name"
        header={<Header counter={`(${parameters.length}${data.truncated ? "+" : ""})`}>Parameters</Header>}
        filter={<TextFilter {...filterProps} filteringPlaceholder="Filter parameters by name or description" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Parameter", width: 240, cell: (p) => p.name },
          {
            id: "value",
            header: "Value",
            width: 220,
            cell: (p) =>
              editing && p.isModifiable ? (
                <Input
                  value={drafts[p.name] ?? p.value}
                  onChange={({ detail }) => setDrafts((prev) => ({ ...prev, [p.name]: detail.value }))}
                />
              ) : (
                p.value || "-"
              ),
          },
          { id: "allowed", header: "Allowed values", width: 160, cell: (p) => p.allowedValues || "-" },
          { id: "modifiable", header: "Modifiable", width: 100, cell: (p) => (p.isModifiable ? "Yes" : "No") },
          { id: "source", header: "Source", width: 120, cell: (p) => p.source || "-" },
          { id: "apply", header: "Apply type", width: 120, cell: (p) => p.applyType || p.applyMethod || "-" },
          { id: "type", header: "Data type", width: 100, cell: (p) => p.dataType || "-" },
          { id: "desc", header: "Description", cell: (p) => p.description || "-" },
        ]}
      />

      {resetOpen && (
        <ConfirmModal
          visible
          title={`Reset parameter group ${group.name}`}
          confirmLabel="Reset"
          onDismiss={() => setResetOpen(false)}
          onConfirm={async () => {
            const res = await run(
              () =>
                api("/api/rds/parameter-groups", {
                  method: "PUT",
                  body: JSON.stringify({ action: "reset", kind, name: group.name }),
                }),
              `All parameters in ${group.name} reset to defaults.`,
            );
            if (res.ok) {
              setResetOpen(false);
              await mutate();
            }
          }}
        >
          <Box>Reset all modified parameters in <b>{group.name}</b> back to their engine defaults?</Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
