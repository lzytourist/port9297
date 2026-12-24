"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Header from "@cloudscape-design/components/header";
import Modal from "@cloudscape-design/components/modal";
import Pagination from "@cloudscape-design/components/pagination";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";

export interface PolicyRow {
  name: string;
  arn: string;
  type: "AWS managed" | "Customer managed";
  attachmentCount?: number;
  description?: string;
}

export const policyHref = (arn: string) => `/iam/policies/details?arn=${encodeURIComponent(arn)}`;

/** Policies are stored and shown, but the emulator doesn't check them on requests. */
export function NotEnforcedNotice() {
  return (
    <Alert type="info" header="Permissions aren't enforced by AWS Emulator">
      You can create users, roles and policies and attach them as in AWS, which is good practice for writing policies.
      But the emulator allows every request, whatever the policies say, so a missing permission won&apos;t cause an
      error here as it would in AWS.
    </Alert>
  );
}

export { ConsoleLink };

/** A searchable table of policies to choose from, AWS managed and your own. */
export function PolicyPicker(props: {
  selected: PolicyRow[];
  onChange: (selected: PolicyRow[]) => void;
  /** Policies to leave out, such as those already attached. */
  excludeArns?: string[];
}) {
  const { data, isLoading } = useApi<{ policies: PolicyRow[] }>("/api/iam/policies?scope=all");
  const [type, setType] = useState("all");
  const policies = (data?.policies ?? []).filter(
    (p) =>
      !props.excludeArns?.includes(p.arn) &&
      (type === "all" || (type === "aws" ? p.type === "AWS managed" : p.type === "Customer managed")),
  );
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(policies, {
    filtering: {
      fields: ["name", "description"],
      noMatch: (
        <Box textAlign="center" color="inherit">
          No policies match.
        </Box>
      ),
    },
    pagination: { pageSize: 10 },
    sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
  });

  return (
    <Table
      {...collectionProps}
      variant="embedded"
      loading={isLoading}
      loadingText="Loading policies"
      items={items}
      trackBy="arn"
      selectionType="multi"
      selectedItems={props.selected}
      onSelectionChange={({ detail }) => props.onChange(detail.selectedItems)}
      header={
        <Header
          counter={props.selected.length ? `(${props.selected.length} selected)` : undefined}
          actions={
            <SegmentedControl
              label="Policy type"
              selectedId={type}
              onChange={({ detail }) => setType(detail.selectedId)}
              options={[
                { id: "all", text: "All types" },
                { id: "aws", text: "AWS managed" },
                { id: "customer", text: "Customer managed" },
              ]}
            />
          }
        >
          Permissions policies
        </Header>
      }
      filter={
        <TextFilter {...filterProps} filteringPlaceholder="Find policies by name" countText={`${filteredItemsCount} matches`} />
      }
      pagination={<Pagination {...paginationProps} />}
      columnDefinitions={[
        { id: "name", header: "Policy name", sortingField: "name", cell: (p) => p.name },
        { id: "type", header: "Type", sortingField: "type", cell: (p) => p.type },
        { id: "description", header: "Description", cell: (p) => p.description ?? "-" },
      ]}
    />
  );
}

/** The managed policies attached to a user or role, with add and remove. */
export function AttachedPolicies(props: {
  kind: "user" | "role";
  name: string;
  policies: { name: string; arn: string }[];
  onChanged: () => void;
}) {
  const run = useAction();
  const [selected, setSelected] = useState<{ name: string; arn: string }[]>([]);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(false);
  const base = `/api/iam/${props.kind === "user" ? "users" : "roles"}/${props.name}/policies`;

  return (
    <>
      <Table
        items={props.policies}
        trackBy="arn"
        selectionType="multi"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={`(${props.policies.length})`}
            description={`Managed policies attached to this ${props.kind}.`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={selected.length === 0} onClick={() => setRemoving(true)}>
                  Remove
                </Button>
                <Button variant="primary" onClick={() => setAdding(true)}>
                  Add permissions
                </Button>
              </SpaceBetween>
            }
          >
            Permissions policies
          </Header>
        }
        columnDefinitions={[
          { id: "name", header: "Policy name", cell: (p) => <ConsoleLink href={policyHref(p.arn)}>{p.name}</ConsoleLink> },
          {
            id: "type",
            header: "Type",
            cell: (p) => (p.arn.startsWith("arn:aws:iam::aws:") ? "AWS managed" : "Customer managed"),
          },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            No policies attached.
          </Box>
        }
      />
      {adding && (
        <AddPermissionsModal
          base={base}
          excludeArns={props.policies.map((p) => p.arn)}
          onDismiss={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            props.onChanged();
          }}
        />
      )}
      <ConfirmModal
        visible={removing}
        title="Remove permissions"
        confirmLabel="Remove"
        onDismiss={() => setRemoving(false)}
        onConfirm={async () => {
          const done = await run(
            async () => {
              for (const p of selected) {
                await api(base, { method: "DELETE", body: JSON.stringify({ policyArn: p.arn }) });
              }
            },
            `Removed ${selected.length} polic${selected.length === 1 ? "y" : "ies"} from ${props.name}.`,
          );
          setRemoving(false);
          if (done.ok) setSelected([]);
          props.onChanged();
        }}
      >
        <Box>Remove {selected.map((p) => p.name).join(", ")}?</Box>
      </ConfirmModal>
    </>
  );
}

function AddPermissionsModal(props: { base: string; excludeArns: string[]; onDismiss: () => void; onDone: () => void }) {
  const run = useAction();
  const [selected, setSelected] = useState<PolicyRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  return (
    <Modal
      visible
      size="max"
      header="Add permissions"
      onDismiss={props.onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={props.onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={selected.length === 0}
              onClick={async () => {
                setBusy(true);
                const done = await run(
                  async () => {
                    for (const p of selected) {
                      await api(props.base, { method: "POST", body: JSON.stringify({ policyArn: p.arn }) });
                    }
                  },
                  `Added ${selected.length} polic${selected.length === 1 ? "y" : "ies"}.`,
                  { inlineError: true },
                );
                setBusy(false);
                if (done.ok) props.onDone();
                else setError(done.error);
              }}
            >
              Add permissions
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <ActionErrorAlert error={error} />
        <PolicyPicker selected={selected} onChange={setSelected} excludeArns={props.excludeArns} />
      </SpaceBetween>
    </Modal>
  );
}
