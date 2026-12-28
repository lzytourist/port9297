"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { paramGroupHref, rdsCrumbs, refreshRds } from "@/components/rds";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { parameterGroupNameError, type ParameterGroupSummary } from "@/lib/rds";

export default function ParameterGroupsPage() {
  useBreadcrumbs(rdsCrumbs("parameter-groups"));
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ parameterGroups: ParameterGroupSummary[] }>("/api/rds/parameter-groups");
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<ParameterGroupSummary | null>(null);

  const groups = data?.parameterGroups ?? [];
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(groups, {
    filtering: {
      filteringFunction: (g, text) => {
        const q = text.toLowerCase();
        return [g.name, g.family, g.description, g.kind].some((v) => v.toLowerCase().includes(q));
      },
      empty: <Box textAlign="center">No parameter groups.</Box>,
      noMatch: <Box textAlign="center">No matching parameter groups.</Box>,
    },
    pagination: { pageSize: 25 },
    selection: { trackBy: "key" },
  });

  const selected = collectionProps.selectedItems?.[0] ?? null;
  const familiesByKind = {
    instance: [...new Set(groups.filter((g) => g.kind === "instance").map((g) => g.family))].sort(),
    cluster: [...new Set(groups.filter((g) => g.kind === "cluster").map((g) => g.family))].sort(),
  };

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        variant="full-page"
        items={items}
        loading={isLoading}
        selectionType="single"
        trackBy="key"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={`(${groups.length})`}
            description="Manage DB parameter groups and DB cluster parameter groups."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button
                  disabled={!selected || selected.isDefault}
                  onClick={() => selected && setDeleting(selected)}
                >
                  Delete
                </Button>
                <Button variant="primary" onClick={() => setCreating(true)}>
                  Create parameter group
                </Button>
              </SpaceBetween>
            }
          >
            Parameter groups
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find parameter groups" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "name",
            header: "Name",
            cell: (g) => <ConsoleLink href={paramGroupHref(g.kind, g.name)}>{g.name}</ConsoleLink>,
          },
          { id: "type", header: "Type", cell: (g) => (g.kind === "cluster" ? "DB cluster parameter group" : "DB parameter group") },
          { id: "family", header: "Family", cell: (g) => g.family },
          { id: "description", header: "Description", cell: (g) => g.description || "-" },
        ]}
      />

      {creating && (
        <CreateParameterGroupModal
          familiesByKind={familiesByKind}
          onDismiss={() => setCreating(false)}
          onDone={() => {
            setCreating(false);
            void mutate();
          }}
        />
      )}

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete parameter group ${deleting.name}`}
          confirmLabel="Delete"
          confirmPhrase={deleting.name}
          onDismiss={() => setDeleting(null)}
          onConfirm={async () => {
            const res = await run(
              () =>
                api(`/api/rds/parameter-groups?kind=${deleting.kind}&name=${encodeURIComponent(deleting.name)}`, {
                  method: "DELETE",
                }),
              `Parameter group ${deleting.name} deleted.`,
            );
            if (res.ok) {
              setDeleting(null);
              actions.setSelectedItems([]);
              await refreshRds();
            }
          }}
        >
          <Box>Permanently delete parameter group <b>{deleting.name}</b>?</Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

const FALLBACK_FAMILIES = {
  instance: ["postgres18", "postgres17", "postgres16", "mysql8.4", "mysql8.0", "mariadb11.4", "aurora-postgresql17", "aurora-mysql8.0"],
  cluster: ["aurora-postgresql17", "aurora-postgresql16", "aurora-mysql8.0", "postgres17", "postgres18"],
};

function CreateParameterGroupModal(props: {
  familiesByKind: { instance: string[]; cluster: string[] };
  onDismiss: () => void;
  onDone: () => void;
}) {
  const [kind, setKind] = useState<"instance" | "cluster">("instance");
  const families = props.familiesByKind[kind].length ? props.familiesByKind[kind] : FALLBACK_FAMILIES[kind];
  const [family, setFamily] = useState(families[0] ?? "postgres17");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const effectiveFamily = families.includes(family) ? family : families[0] ?? "";
  const problem =
    parameterGroupNameError(name) ||
    (!effectiveFamily ? "Choose a parameter group family." : null) ||
    (!description.trim() ? "Enter a description." : null);

  return (
    <FormModal
      title="Create parameter group"
      submitLabel="Create"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/rds/parameter-groups", {
              method: "POST",
              body: JSON.stringify({ kind, name, family: effectiveFamily, description }),
            }),
          `Parameter group ${name} created.`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshRds();
          props.onDone();
        }
        return res;
      }}
    >
      <FormField label="Type">
        <RadioGroup
          value={kind}
          onChange={({ detail }) => {
            const next = detail.value as "instance" | "cluster";
            setKind(next);
            const nextFams = props.familiesByKind[next].length ? props.familiesByKind[next] : FALLBACK_FAMILIES[next];
            setFamily(nextFams[0] ?? "");
          }}
          items={[
            { value: "instance", label: "DB parameter group" },
            { value: "cluster", label: "DB cluster parameter group" },
          ]}
        />
      </FormField>
      <FormField label="Parameter group family">
        <Select
          selectedOption={effectiveFamily ? { value: effectiveFamily, label: effectiveFamily } : null}
          options={families.map((f) => ({ value: f, label: f }))}
          filteringType="auto"
          onChange={({ detail }) => setFamily(detail.selectedOption.value ?? "")}
        />
      </FormField>
      <FormField label="Group name" description="Letters, digits, and hyphens; cannot start with 'default.'.">
        <Input value={name} placeholder="custom-pg17" onChange={({ detail }) => setName(detail.value)} />
      </FormField>
      <FormField label="Description">
        <Input value={description} placeholder="Custom tuning parameters" onChange={({ detail }) => setDescription(detail.value)} />
      </FormField>
    </FormModal>
  );
}
