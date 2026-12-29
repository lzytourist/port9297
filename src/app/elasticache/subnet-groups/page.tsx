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
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { ecacheCrumbs, refreshElastiCache } from "@/components/elasticache";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import type { Subnet } from "@/lib/ec2";
import { subnetGroupFormError, type CacheSubnetGroupItem } from "@/lib/elasticache";

export default function SubnetGroupsPage() {
  useBreadcrumbs(ecacheCrumbs({ text: "Subnet groups", href: "/elasticache/subnet-groups" }));
  const run = useAction();

  const { data: groups = [], isLoading, mutate } = useApi<CacheSubnetGroupItem[]>("/api/elasticache/subnet-groups");
  const { data: opts } = useApi<{ subnets: Subnet[] }>("/api/elasticache/caches?options=1");

  const [selected, setSelected] = useState<CacheSubnetGroupItem[]>([]);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [subnetIds, setSubnetIds] = useState<string[]>([]);

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(groups, {
    filtering: { filteringFunction: (g, q) => g.name.toLowerCase().includes(q.toLowerCase()) || g.vpcId.toLowerCase().includes(q.toLowerCase()) },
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
        trackBy="name"
        header={
          <Header
            variant="h1"
            counter={`(${groups.length})`}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button disabled={!active} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    setName("");
                    setDescription("ElastiCache subnet group");
                    setSubnetIds((opts?.subnets ?? []).slice(0, 2).map((s) => s.id));
                    setCreating(true);
                  }}
                >
                  Create subnet group
                </Button>
              </SpaceBetween>
            }
          >
            Subnet groups
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find subnet groups"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (g) => <b>{g.name}</b> },
          { id: "vpc", header: "VPC ID", cell: (g) => g.vpcId || "-" },
          { id: "subnets", header: "Subnets", cell: (g) => g.subnetIds.join(", ") || "-" },
          { id: "desc", header: "Description", cell: (g) => g.description || "-" },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            <b>No subnet groups</b>
          </Box>
        }
      />

      {creating && (
        <FormModal
          title="Create cache subnet group"
          submitLabel="Create"
          problem={subnetGroupFormError({ name, description, subnetIds })}
          onDismiss={() => setCreating(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/elasticache/subnet-groups", {
                  method: "POST",
                  body: JSON.stringify({ name, description, subnetIds }),
                }),
              `Created subnet group ${name.trim()}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setCreating(false);
              refreshElastiCache();
              void mutate();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField label="Name">
              <Input value={name} onChange={({ detail }) => setName(detail.value)} placeholder="cache-subnets" />
            </FormField>
            <FormField label="Description">
              <Input value={description} onChange={({ detail }) => setDescription(detail.value)} />
            </FormField>
            <FormField label="Subnets">
              <Multiselect
                selectedOptions={subnetIds.map((id) => ({ label: id, value: id }))}
                onChange={({ detail }) => setSubnetIds(detail.selectedOptions.map((o) => o.value ?? ""))}
                options={(opts?.subnets ?? []).map((s) => ({ label: `${s.id} (${s.az} · ${s.vpcId})`, value: s.id }))}
                placeholder="Select subnets"
              />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      <ConfirmModal
        visible={confirmDelete && Boolean(active)}
        title={`Delete subnet group ${active?.name ?? ""}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (!active) return;
          const res = await run(
            () =>
              api("/api/elasticache/subnet-groups", {
                method: "DELETE",
                body: JSON.stringify({ name: active.name }),
              }),
            `Deleted subnet group ${active.name}.`,
          );
          if (res.ok) {
            setSelected([]);
            setConfirmDelete(false);
            refreshElastiCache();
            void mutate();
          }
        }}
      >
        Delete subnet group <b>{active?.name}</b>?
      </ConfirmModal>
    </SpaceBetween>
  );
}
