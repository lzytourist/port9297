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
import { eventsCrumbs } from "@/components/events";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { copyable, refreshSchedulerPipes, SchedulerStateBadge } from "@/components/scheduler-pipes";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { s3TagsError } from "@/lib/s3";
import {
  scheduleGroupFormError,
  type ScheduleGroupItem,
  type TagPair,
} from "@/lib/scheduler-pipes";

export default function ScheduleGroupsPage() {
  useBreadcrumbs(eventsCrumbs({ text: "Schedule groups", href: "/events/schedule-groups" }));
  const run = useAction();

  const { data: groups = [], isLoading, mutate } = useApi<ScheduleGroupItem[]>("/api/events/schedule-groups");
  const [selected, setSelected] = useState<ScheduleGroupItem[]>([]);
  const [modalMode, setModalMode] = useState<"create" | "tags" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [name, setName] = useState("");
  const [tags, setTags] = useState<TagPair[]>([]);

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(groups, {
    filtering: {
      filteringFunction: (g, q) => g.name.toLowerCase().includes(q.toLowerCase()),
    },
    pagination: { pageSize: 20 },
  });

  const active = selected[0];

  const openCreate = () => {
    setName("");
    setTags([]);
    setModalMode("create");
  };

  const openTags = () => {
    if (!active) return;
    setTags(active.tags.map((t) => ({ ...t })));
    setModalMode("tags");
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
            counter={`(${groups.length})`}
            description="Organize EventBridge Scheduler schedules into logical groups with shared tags."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button disabled={!active} onClick={openTags}>
                  Manage tags
                </Button>
                <Button disabled={!active || active.name === "default"} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={openCreate}>
                  Create schedule group
                </Button>
              </SpaceBetween>
            }
          >
            Schedule groups
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find schedule groups"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          {
            id: "name",
            header: "Group name",
            cell: (g) => (
              <ConsoleLink href={`/events/schedules?group=${encodeURIComponent(g.name)}`}>{g.name}</ConsoleLink>
            ),
          },
          { id: "state", header: "State", cell: (g) => <SchedulerStateBadge state={g.state} /> },
          { id: "arn", header: "ARN", cell: (g) => (g.arn ? copyable(g.arn, "ARN") : "-") },
          { id: "tags", header: "Tags", cell: (g) => g.tags.length },
          { id: "created", header: "Created", cell: (g) => (g.createdAt ? formatDate(g.createdAt) : "-") },
        ]}
      />

      {modalMode === "create" && (
        <FormModal
          title="Create schedule group"
          submitLabel="Create schedule group"
          size="large"
          problem={scheduleGroupFormError(name) ?? s3TagsError(tags, 50)}
          onDismiss={() => setModalMode(null)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/events/schedule-groups", {
                  method: "POST",
                  body: JSON.stringify({ name, tags }),
                }),
              `Created schedule group ${name.trim()}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setModalMode(null);
              refreshSchedulerPipes();
              void mutate();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField label="Schedule group name" constraintText="1–64 characters: letters, digits, dots, hyphens, underscores.">
              <Input value={name} placeholder="billing-jobs" onChange={({ detail }) => setName(detail.value)} />
            </FormField>
            <FormField label="Tags - optional">
              <S3TagsEditor tags={tags} onChange={setTags} max={50} />
            </FormField>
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
                api("/api/events/schedule-groups", {
                  method: "PATCH",
                  body: JSON.stringify({ arn: active.arn, tags }),
                }),
              `Updated tags for schedule group ${active.name}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setModalMode(null);
              refreshSchedulerPipes();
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
          title="Delete schedule group"
          confirmLabel="Delete"
          onDismiss={() => setConfirmDelete(false)}
          onConfirm={async () => {
            const res = await run(
              () =>
                api(`/api/events/schedule-groups?name=${encodeURIComponent(active.name)}`, {
                  method: "DELETE",
                }),
              `Deleted schedule group ${active.name}.`,
            );
            if (res.ok) {
              setSelected([]);
              setConfirmDelete(false);
              refreshSchedulerPipes();
              void mutate();
            }
          }}
        >
          Delete schedule group <b>{active.name}</b> and all schedules inside it?
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
