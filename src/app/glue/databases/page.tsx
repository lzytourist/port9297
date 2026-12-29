"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Button from "@cloudscape-design/components/button";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { glueCrumbs, refreshAthenaGlue } from "@/components/athena-glue";
import { api } from "@/lib/api";
import {
  glueIdentifierError,
  type GlueDatabaseItem,
  type TagPair,
} from "@/lib/athena-glue";
import { formatDate } from "@/lib/format";
import { s3TagsError } from "@/lib/s3";

export default function GlueDatabasesPage() {
  useBreadcrumbs(glueCrumbs({ text: "Databases", href: "/glue/databases" }));
  const run = useAction();

  const { data: databases = [], isLoading, mutate } = useApi<GlueDatabaseItem[]>("/api/glue/databases");
  const [selected, setSelected] = useState<GlueDatabaseItem[]>([]);
  const [modalMode, setModalMode] = useState<"create" | "edit" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [locationUri, setLocationUri] = useState("");
  const [tags, setTags] = useState<TagPair[]>([]);

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(databases, {
    filtering: {
      filteringFunction: (d, q) =>
        d.name.toLowerCase().includes(q.toLowerCase()) ||
        (d.description ?? "").toLowerCase().includes(q.toLowerCase()),
    },
    pagination: { pageSize: 20 },
  });

  const active = selected[0];

  const openCreate = () => {
    setName("");
    setDescription("");
    setLocationUri("");
    setTags([]);
    setModalMode("create");
  };

  const openEdit = () => {
    if (!active) return;
    setName(active.name);
    setDescription(active.description ?? "");
    setLocationUri(active.locationUri ?? "");
    setTags((active.tags ?? []).map((t) => ({ ...t })));
    setModalMode("edit");
  };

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
            counter={`(${databases.length})`}
            description="Logical namespaces grouping Glue Data Catalog tables."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button disabled={!active} onClick={openEdit}>
                  Edit
                </Button>
                <Button disabled={!active || active.name === "default"} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={openCreate}>
                  Add database
                </Button>
              </SpaceBetween>
            }
          >
            Databases
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find databases"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "name",
            header: "Database name",
            cell: (d) => <ConsoleLink href={`/glue/tables?database=${encodeURIComponent(d.name)}`}>{d.name}</ConsoleLink>,
          },
          { id: "tables", header: "Tables", cell: (d) => d.tableCount ?? 0 },
          { id: "desc", header: "Description", cell: (d) => d.description || "-" },
          { id: "loc", header: "Location", cell: (d) => d.locationUri || "-" },
          { id: "tags", header: "Tags", cell: (d) => d.tags?.length ?? 0 },
          { id: "created", header: "Created", cell: (d) => (d.createdAt ? formatDate(d.createdAt) : "-") },
        ]}
      />

      {modalMode && (
        <FormModal
          title={modalMode === "create" ? "Add database" : `Edit database: ${name}`}
          submitLabel={modalMode === "create" ? "Create database" : "Save changes"}
          size="large"
          problem={
            (modalMode === "create" ? glueIdentifierError(name, "Database name") : null) ??
            s3TagsError(tags, 50)
          }
          onDismiss={() => setModalMode(null)}
          onSubmit={async (runModal) => {
            const isCreate = modalMode === "create";
            const res = await runModal(
              () =>
                api("/api/glue/databases", {
                  method: isCreate ? "POST" : "PATCH",
                  body: JSON.stringify({ name, description, locationUri, tags }),
                }),
              isCreate ? `Created Glue database ${name.trim()}.` : `Updated Glue database ${name}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setModalMode(null);
              refreshAthenaGlue();
              void mutate();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField label="Database name">
              <Input
                value={name}
                disabled={modalMode === "edit"}
                placeholder="analytics_db"
                onChange={({ detail }) => setName(detail.value)}
              />
            </FormField>
            <FormField label="Description - optional">
              <Input value={description} onChange={({ detail }) => setDescription(detail.value)} />
            </FormField>
            <FormField label="Location S3 URI - optional">
              <Input
                value={locationUri}
                placeholder="s3://my-bucket/warehouse/"
                onChange={({ detail }) => setLocationUri(detail.value)}
              />
            </FormField>
            <FormField label="Tags - optional">
              <S3TagsEditor tags={tags} onChange={setTags} max={50} />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      {confirmDelete && active && (
        <ConfirmModal
          visible
          title="Delete database"
          confirmLabel="Delete"
          onDismiss={() => setConfirmDelete(false)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/glue/databases?name=${encodeURIComponent(active.name)}`, { method: "DELETE" }),
              `Deleted Glue database ${active.name}.`,
            );
            if (res.ok) {
              setSelected([]);
              setConfirmDelete(false);
              refreshAthenaGlue();
              void mutate();
            }
          }}
        >
          Delete Glue database <b>{active.name}</b>?
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
