"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import Pagination from "@cloudscape-design/components/pagination";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { rdsCrumbs, refreshRds, vpcHref } from "@/components/rds";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { subnetGroupError, type RdsCreateOptions, type SubnetGroupSummary } from "@/lib/rds";

export default function SubnetGroupsPage() {
  useBreadcrumbs(rdsCrumbs("subnet-groups"));
  const run = useAction();
  const { data, isLoading, mutate } = useApi<{ subnetGroups: SubnetGroupSummary[] }>("/api/rds/subnet-groups");
  const { data: options } = useApi<RdsCreateOptions>("/api/rds/options");
  const [modal, setModal] = useState<{ mode: "create" } | { mode: "edit"; group: SubnetGroupSummary } | null>(null);
  const [deleting, setDeleting] = useState<SubnetGroupSummary | null>(null);

  const groups = data?.subnetGroups ?? [];
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(groups, {
    filtering: {
      filteringFunction: (g, text) => {
        const q = text.toLowerCase();
        return [g.name, g.description, g.vpcId, g.status, ...g.subnets.map((s) => `${s.id} ${s.az}`)].some((v) =>
          v.toLowerCase().includes(q),
        );
      },
      empty: <Box textAlign="center">No DB subnet groups.</Box>,
      noMatch: <Box textAlign="center">No matching DB subnet groups.</Box>,
    },
    pagination: { pageSize: 25 },
    selection: { trackBy: "name" },
  });

  const selected = collectionProps.selectedItems?.[0] ?? null;

  return (
    <SpaceBetween size="l">
      <Table
        {...collectionProps}
        variant="full-page"
        items={items}
        loading={isLoading}
        selectionType="single"
        trackBy="name"
        header={
          <Header
            variant="awsui-h1-sticky"
            counter={`(${groups.length})`}
            description="A DB subnet group is a collection of subnets in a VPC spanning at least two Availability Zones."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => selected && setModal({ mode: "edit", group: selected })}>
                  Edit
                </Button>
                <Button
                  disabled={!selected || selected.name === "default"}
                  onClick={() => selected && setDeleting(selected)}
                >
                  Delete
                </Button>
                <Button variant="primary" onClick={() => setModal({ mode: "create" })}>
                  Create DB subnet group
                </Button>
              </SpaceBetween>
            }
          >
            Subnet groups
          </Header>
        }
        filter={<TextFilter {...filterProps} filteringPlaceholder="Find subnet groups" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (g) => g.name },
          { id: "description", header: "Description", cell: (g) => g.description || "-" },
          { id: "status", header: "Status", cell: (g) => g.status || "-" },
          {
            id: "vpc",
            header: "VPC",
            cell: (g) => (g.vpcId ? <ConsoleLink href={vpcHref(g.vpcId)}>{g.vpcId}</ConsoleLink> : "-"),
          },
          {
            id: "subnets",
            header: "Subnets & AZs",
            cell: (g) =>
              g.subnets.length
                ? `${g.subnets.length} subnets (${[...new Set(g.subnets.map((s) => s.az))].sort().join(", ")})`
                : "Default VPC subnets",
          },
        ]}
      />

      {modal && (
        <SubnetGroupModal
          mode={modal.mode}
          existing={modal.mode === "edit" ? modal.group : undefined}
          options={options}
          onDismiss={() => setModal(null)}
          onDone={() => {
            setModal(null);
            actions.setSelectedItems([]);
            void mutate();
          }}
        />
      )}

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete DB subnet group ${deleting.name}`}
          confirmLabel="Delete"
          confirmPhrase={deleting.name}
          onDismiss={() => setDeleting(null)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/rds/subnet-groups?name=${encodeURIComponent(deleting.name)}`, { method: "DELETE" }),
              `DB subnet group ${deleting.name} deleted.`,
            );
            if (res.ok) {
              setDeleting(null);
              actions.setSelectedItems([]);
              await refreshRds();
            }
          }}
        >
          <Box>Delete DB subnet group <b>{deleting.name}</b>?</Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

function SubnetGroupModal(props: {
  mode: "create" | "edit";
  existing?: SubnetGroupSummary;
  options?: RdsCreateOptions;
  onDismiss: () => void;
  onDone: () => void;
}) {
  const vpcs = props.options?.vpcs ?? [];
  const defaultVpc = vpcs.find((v) => v.isDefault) ?? vpcs[0];
  const [name, setName] = useState(props.existing?.name ?? "");
  const [description, setDescription] = useState(props.existing?.description ?? "");
  const [vpcId, setVpcId] = useState(props.existing?.vpcId || defaultVpc?.id || "");
  const [subnetIds, setSubnetIds] = useState<string[]>(props.existing?.subnets.map((s) => s.id) ?? []);

  const activeVpcId = vpcId || defaultVpc?.id || "";
  const vpcSubnets = (props.options?.subnets ?? []).filter((s) => s.vpcId === activeVpcId);
  const selectedAzs = vpcSubnets.filter((s) => subnetIds.includes(s.id)).map((s) => s.az);

  const problem =
    props.mode === "create"
      ? subnetGroupError(name, description, selectedAzs)
      : !description.trim()
        ? "Enter a description."
        : new Set(selectedAzs).size < 2
          ? "Select subnets in at least two distinct Availability Zones."
          : null;

  const vpcOptions = vpcs.map((v) => ({
    value: v.id,
    label: v.isDefault ? `Default VPC (${v.id})` : v.name ? `${v.name} (${v.id})` : v.id,
    description: v.cidr,
  }));
  const subnetOptions = vpcSubnets.map((s) => ({
    value: s.id,
    label: `${s.id} (${s.az})`,
    description: `${s.cidr}${s.name ? ` · ${s.name}` : ""}`,
  }));

  return (
    <FormModal
      title={props.mode === "create" ? "Create DB subnet group" : `Edit DB subnet group: ${props.existing?.name}`}
      submitLabel={props.mode === "create" ? "Create" : "Save"}
      problem={problem}
      size="large"
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/rds/subnet-groups", {
              method: props.mode === "create" ? "POST" : "PUT",
              body: JSON.stringify({ name, description, subnetIds }),
            }),
          props.mode === "create" ? `DB subnet group ${name} created.` : `DB subnet group ${name} updated.`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshRds();
          props.onDone();
        }
        return res;
      }}
    >
      <FormField label="Name">
        <Input value={name} disabled={props.mode === "edit"} placeholder="my-db-subnet-group" onChange={({ detail }) => setName(detail.value)} />
      </FormField>
      <FormField label="Description">
        <Input value={description} placeholder="Subnets for RDS databases" onChange={({ detail }) => setDescription(detail.value)} />
      </FormField>
      <FormField label="VPC">
        <Select
          disabled={props.mode === "edit"}
          selectedOption={vpcOptions.find((o) => o.value === activeVpcId) ?? null}
          options={vpcOptions}
          onChange={({ detail }) => {
            setVpcId(detail.selectedOption.value ?? "");
            setSubnetIds([]);
          }}
        />
      </FormField>
      <FormField label="Subnets" description="Select at least two subnets across two or more Availability Zones.">
        <Multiselect
          selectedOptions={subnetOptions.filter((o) => subnetIds.includes(o.value))}
          options={subnetOptions}
          placeholder="Select subnets"
          onChange={({ detail }) => setSubnetIds(detail.selectedOptions.map((o) => o.value!).filter(Boolean))}
        />
      </FormField>
    </FormModal>
  );
}
