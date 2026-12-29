"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { ecacheCrumbs, refreshElastiCache } from "@/components/elasticache";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import {
  PARAMETER_GROUP_FAMILIES,
  parameterGroupFormError,
  type CacheParameterGroupItem,
} from "@/lib/elasticache";

export default function ParameterGroupsPage() {
  useBreadcrumbs(ecacheCrumbs({ text: "Parameter groups", href: "/elasticache/parameter-groups" }));
  const run = useAction();

  const { data: groups = [], isLoading, mutate } = useApi<CacheParameterGroupItem[]>(
    "/api/elasticache/parameter-groups",
  );
  const [selected, setSelected] = useState<CacheParameterGroupItem[]>([]);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [name, setName] = useState("");
  const [family, setFamily] = useState<string>("valkey8");
  const [description, setDescription] = useState("");

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(groups, {
    filtering: {
      filteringFunction: (g, q) =>
        g.name.toLowerCase().includes(q.toLowerCase()) || g.family.toLowerCase().includes(q.toLowerCase()),
    },
    pagination: { pageSize: 20 },
  });
  const active = selected[0];
  const isDefault = active?.name.startsWith("default.");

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
                <Button disabled={!active || isDefault} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    setName("");
                    setFamily("valkey8");
                    setDescription("Custom Valkey parameters");
                    setCreating(true);
                  }}
                >
                  Create parameter group
                </Button>
              </SpaceBetween>
            }
          >
            Parameter groups
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find parameter groups"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (g) => <b>{g.name}</b> },
          { id: "family", header: "Family", cell: (g) => g.family },
          { id: "desc", header: "Description", cell: (g) => g.description || "-" },
        ]}
        empty={
          <Box textAlign="center" color="inherit">
            <b>No parameter groups</b>
          </Box>
        }
      />

      {creating && (
        <FormModal
          title="Create cache parameter group"
          submitLabel="Create"
          problem={parameterGroupFormError({ name, family, description })}
          onDismiss={() => setCreating(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/elasticache/parameter-groups", {
                  method: "POST",
                  body: JSON.stringify({ name, family, description }),
                }),
              `Created parameter group ${name.trim()}.`,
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
              <Input value={name} onChange={({ detail }) => setName(detail.value)} placeholder="custom-valkey8" />
            </FormField>
            <FormField label="Family">
              <Select
                selectedOption={{ label: family, value: family }}
                onChange={({ detail }) => setFamily(detail.selectedOption.value ?? "valkey8")}
                options={PARAMETER_GROUP_FAMILIES.map((f) => ({ label: f, value: f }))}
              />
            </FormField>
            <FormField label="Description">
              <Input value={description} onChange={({ detail }) => setDescription(detail.value)} />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      <ConfirmModal
        visible={confirmDelete && Boolean(active)}
        title={`Delete parameter group ${active?.name ?? ""}?`}
        confirmLabel="Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (!active) return;
          const res = await run(
            () =>
              api("/api/elasticache/parameter-groups", {
                method: "DELETE",
                body: JSON.stringify({ name: active.name }),
              }),
            `Deleted parameter group ${active.name}.`,
          );
          if (res.ok) {
            setSelected([]);
            setConfirmDelete(false);
            refreshElastiCache();
            void mutate();
          }
        }}
      >
        Delete parameter group <b>{active?.name}</b>?
      </ConfirmModal>
    </SpaceBetween>
  );
}
