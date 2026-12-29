"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import {
  athenaCrumbs,
  GlueStateBadge,
  refreshAthenaGlue,
} from "@/components/athena-glue";
import { api } from "@/lib/api";
import {
  athenaWorkGroupFormError,
  s3ObjectHrefFromUri,
  type AthenaWorkGroupItem,
  type TagPair,
} from "@/lib/athena-glue";
import { s3TagsError } from "@/lib/s3";

export default function AthenaWorkGroupsPage() {
  useBreadcrumbs(athenaCrumbs({ text: "Workgroups", href: "/athena/workgroups" }));
  const run = useAction();

  const { data: workGroups = [], isLoading, mutate } = useApi<AthenaWorkGroupItem[]>("/api/athena/workgroups");
  const { data: opts } = useApi<{ buckets: { name: string }[] }>("/api/athena/workgroups?options=1");

  const [selected, setSelected] = useState<AthenaWorkGroupItem[]>([]);
  const [modalMode, setModalMode] = useState<"create" | "edit" | "tags" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [outputLocation, setOutputLocation] = useState("");
  const [enforce, setEnforce] = useState(false);
  const [cwMetrics, setCwMetrics] = useState(true);
  const [wgState, setWgState] = useState<"ENABLED" | "DISABLED">("ENABLED");
  const [tags, setTags] = useState<TagPair[]>([]);

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(workGroups, {
    filtering: {
      filteringFunction: (w, q) =>
        w.name.toLowerCase().includes(q.toLowerCase()) ||
        (w.description ?? "").toLowerCase().includes(q.toLowerCase()),
    },
    pagination: { pageSize: 20 },
  });

  const active = selected[0];

  const openCreate = () => {
    setName("");
    setDescription("");
    setOutputLocation(opts?.buckets[0] ? `s3://${opts.buckets[0].name}/athena-results/` : "");
    setEnforce(false);
    setCwMetrics(true);
    setWgState("ENABLED");
    setTags([]);
    setModalMode("create");
  };

  const openEdit = () => {
    if (!active) return;
    setName(active.name);
    setDescription(active.description ?? "");
    setOutputLocation(active.outputLocation ?? "");
    setEnforce(active.enforceWorkGroupConfiguration);
    setCwMetrics(active.publishCloudWatchMetricsEnabled);
    setWgState(active.state === "DISABLED" ? "DISABLED" : "ENABLED");
    setModalMode("edit");
  };

  const openTags = () => {
    if (!active) return;
    setName(active.name);
    setTags((active.tags ?? []).map((t) => ({ ...t })));
    setModalMode("tags");
  };

  const bucketSuggestions = (opts?.buckets ?? []).map((b) => ({
    value: `s3://${b.name}/athena-results/`,
    label: `s3://${b.name}/athena-results/`,
  }));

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
            counter={`(${workGroups.length})`}
            description="Isolate queries, output locations, and cost controls by team or application."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button disabled={!active} onClick={openEdit}>
                  Edit
                </Button>
                <Button disabled={!active} onClick={openTags}>
                  Tags
                </Button>
                <Button disabled={!active || active.name === "primary"} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={openCreate}>
                  Create workgroup
                </Button>
              </SpaceBetween>
            }
          >
            Workgroups
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find workgroups"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Workgroup name", cell: (w) => <b>{w.name}</b> },
          { id: "state", header: "State", cell: (w) => <GlueStateBadge state={w.state} /> },
          { id: "engine", header: "Engine version", cell: (w) => w.engineVersion },
          {
            id: "output",
            header: "Query result location",
            cell: (w) =>
              w.outputLocation ? (
                s3ObjectHrefFromUri(w.outputLocation) ? (
                  <ConsoleLink href={s3ObjectHrefFromUri(w.outputLocation)!}>{w.outputLocation}</ConsoleLink>
                ) : (
                  w.outputLocation
                )
              ) : (
                "-"
              ),
          },
          {
            id: "enforce",
            header: "Enforce settings",
            cell: (w) => (w.enforceWorkGroupConfiguration ? "Yes" : "No"),
          },
          { id: "tags", header: "Tags", cell: (w) => w.tags?.length ?? 0 },
        ]}
      />

      {(modalMode === "create" || modalMode === "edit") && (
        <FormModal
          title={modalMode === "create" ? "Create workgroup" : `Edit workgroup: ${name}`}
          submitLabel={modalMode === "create" ? "Create workgroup" : "Save changes"}
          size="large"
          problem={
            athenaWorkGroupFormError({ name, outputLocation }) ??
            (modalMode === "create" ? s3TagsError(tags, 50) : null)
          }
          onDismiss={() => setModalMode(null)}
          onSubmit={async (runModal) => {
            const isCreate = modalMode === "create";
            const res = await runModal(
              () =>
                api("/api/athena/workgroups", {
                  method: isCreate ? "POST" : "PATCH",
                  body: JSON.stringify({
                    name,
                    description,
                    outputLocation,
                    enforceWorkGroupConfiguration: enforce,
                    publishCloudWatchMetricsEnabled: cwMetrics,
                    ...(isCreate ? { tags } : { kind: "update", state: wgState }),
                  }),
                }),
              isCreate ? `Created workgroup ${name.trim()}.` : `Updated workgroup ${name}.`,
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
            <FormField label="Workgroup name">
              <Input
                value={name}
                disabled={modalMode === "edit"}
                placeholder="analytics-team"
                onChange={({ detail }) => setName(detail.value)}
              />
            </FormField>
            <FormField label="Description - optional">
              <Input value={description} onChange={({ detail }) => setDescription(detail.value)} />
            </FormField>
            <FormField label="Query result location (S3) - optional">
              <SpaceBetween size="xs">
                <Input
                  value={outputLocation}
                  placeholder="s3://my-bucket/athena-results/"
                  onChange={({ detail }) => setOutputLocation(detail.value)}
                />
                {bucketSuggestions.length > 0 && (
                  <Select
                    placeholder="Pick an existing S3 bucket"
                    selectedOption={null}
                    options={bucketSuggestions}
                    onChange={({ detail }) => {
                      if (detail.selectedOption.value) setOutputLocation(detail.selectedOption.value);
                    }}
                  />
                )}
              </SpaceBetween>
            </FormField>
            {modalMode === "edit" && name !== "primary" && (
              <FormField label="State">
                <Select
                  selectedOption={{ value: wgState, label: wgState }}
                  options={[
                    { value: "ENABLED", label: "ENABLED" },
                    { value: "DISABLED", label: "DISABLED" },
                  ]}
                  onChange={({ detail }) =>
                    setWgState(detail.selectedOption.value === "DISABLED" ? "DISABLED" : "ENABLED")
                  }
                />
              </FormField>
            )}
            <Checkbox checked={enforce} onChange={({ detail }) => setEnforce(detail.checked)}>
              Override client-side settings (enforce workgroup configuration)
            </Checkbox>
            <Checkbox checked={cwMetrics} onChange={({ detail }) => setCwMetrics(detail.checked)}>
              Publish query metrics to CloudWatch
            </Checkbox>
            {modalMode === "create" && (
              <FormField label="Tags - optional">
                <S3TagsEditor tags={tags} onChange={setTags} max={50} />
              </FormField>
            )}
          </SpaceBetween>
        </FormModal>
      )}

      {modalMode === "tags" && active && (
        <FormModal
          title={`Manage tags: ${active.name}`}
          submitLabel="Save tags"
          size="large"
          problem={s3TagsError(tags, 50)}
          onDismiss={() => setModalMode(null)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/athena/workgroups", {
                  method: "PATCH",
                  body: JSON.stringify({ name: active.name, kind: "tags", tags }),
                }),
              `Updated tags for workgroup ${active.name}.`,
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
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </FormModal>
      )}

      {confirmDelete && active && (
        <ConfirmModal
          visible
          title="Delete workgroup"
          confirmLabel="Delete"
          onDismiss={() => setConfirmDelete(false)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/athena/workgroups?name=${encodeURIComponent(active.name)}`, { method: "DELETE" }),
              `Deleted workgroup ${active.name}.`,
            );
            if (res.ok) {
              setSelected([]);
              setConfirmDelete(false);
              refreshAthenaGlue();
              void mutate();
            }
          }}
        >
          Delete workgroup <b>{active.name}</b> and any saved queries inside it?
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
