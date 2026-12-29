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
import { FormModal } from "@/components/secrets";
import { glueCrumbs, GlueStateBadge, refreshAthenaGlue } from "@/components/athena-glue";
import { api } from "@/lib/api";
import { glueCrawlerFormError, type GlueCrawlerItem } from "@/lib/athena-glue";
import { formatDate } from "@/lib/format";

interface CrawlerOptions {
  databases: { name: string }[];
  buckets: { name: string }[];
  roles: { name: string; arn: string }[];
}

export default function GlueCrawlersPage() {
  useBreadcrumbs(glueCrumbs({ text: "Crawlers", href: "/glue/crawlers" }));
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const { data: crawlers = [], isLoading, mutate } = useApi<GlueCrawlerItem[]>("/api/glue/crawlers", {
    refreshInterval: (list) =>
      list?.some((c) => c.state === "RUNNING" || c.state === "STOPPING") ? 2000 : 0,
  });
  const { data: opts } = useApi<CrawlerOptions>("/api/glue/crawlers?options=1");

  const [selected, setSelected] = useState<GlueCrawlerItem[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [name, setName] = useState("");
  const [databaseName, setDatabaseName] = useState("default");
  const [s3Target, setS3Target] = useState("");
  const [roleArn, setRoleArn] = useState("");
  const [description, setDescription] = useState("");

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(crawlers, {
    filtering: {
      filteringFunction: (c, q) =>
        c.name.toLowerCase().includes(q.toLowerCase()) ||
        c.databaseName.toLowerCase().includes(q.toLowerCase()),
    },
    pagination: { pageSize: 20 },
  });

  const active = selected[0];

  const openCreate = () => {
    setName("");
    setDatabaseName(opts?.databases[0]?.name ?? "default");
    setS3Target(opts?.buckets[0] ? `s3://${opts.buckets[0].name}/` : "");
    setRoleArn("");
    setDescription("");
    setCreateOpen(true);
  };

  const runAction = async (kind: "start" | "stop") => {
    if (!active) return;
    setBusy(true);
    const res = await run(
      () =>
        api("/api/glue/crawlers", {
          method: "POST",
          body: JSON.stringify({ kind, name: active.name }),
        }),
      kind === "start" ? `Started crawler ${active.name}.` : `Stopping crawler ${active.name}.`,
    );
    setBusy(false);
    if (res.ok) {
      refreshAthenaGlue();
      void mutate();
    }
  };

  const dbOptions = (opts?.databases ?? [{ name: "default" }]).map((d) => ({ value: d.name, label: d.name }));
  const bucketOptions = (opts?.buckets ?? []).map((b) => ({ value: `s3://${b.name}/`, label: `s3://${b.name}/` }));
  const roleOptions = [
    { value: "", label: "Auto-create Port9297GlueServiceRole (recommended)" },
    ...(opts?.roles ?? []).map((r) => ({ value: r.arn, label: r.name, description: r.arn })),
  ];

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
            counter={`(${crawlers.length})`}
            description="Discover and catalog S3 data stores into AWS Glue databases."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button
                  disabled={!active || active.state === "RUNNING"}
                  loading={busy}
                  onClick={() => void runAction("start")}
                >
                  Run crawler
                </Button>
                <Button
                  disabled={!active || active.state !== "RUNNING"}
                  loading={busy}
                  onClick={() => void runAction("stop")}
                >
                  Stop
                </Button>
                <Button disabled={!active} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={openCreate}>
                  Create crawler
                </Button>
              </SpaceBetween>
            }
          >
            Crawlers
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find crawlers"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        empty={
          <Box textAlign="center" color="inherit" padding="l">
            <b>No crawlers</b>
            <Box variant="p" color="text-body-secondary">
              Create an S3 crawler; Port9297 automatically provisions a Glue IAM role if none is selected.
            </Box>
            <Button onClick={openCreate}>Create crawler</Button>
          </Box>
        }
        columnDefinitions={[
          { id: "name", header: "Crawler name", cell: (c) => <b>{c.name}</b> },
          { id: "state", header: "State", cell: (c) => <GlueStateBadge state={c.state} /> },
          { id: "db", header: "Database", cell: (c) => c.databaseName },
          { id: "targets", header: "S3 targets", cell: (c) => c.s3Targets.join(", ") || "-" },
          { id: "lastStatus", header: "Last crawl status", cell: (c) => c.lastCrawlStatus || "-" },
          { id: "lastTime", header: "Last crawl", cell: (c) => (c.lastCrawlTime ? formatDate(c.lastCrawlTime) : "-") },
        ]}
      />

      {createOpen && (
        <FormModal
          title="Create crawler"
          submitLabel="Create crawler"
          size="large"
          problem={glueCrawlerFormError({ name, databaseName, s3Target })}
          onDismiss={() => setCreateOpen(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/glue/crawlers", {
                  method: "POST",
                  body: JSON.stringify({
                    kind: "create",
                    name,
                    databaseName,
                    s3Target,
                    roleArn: roleArn || undefined,
                    description,
                  }),
                }),
              `Created crawler ${name.trim()}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setCreateOpen(false);
              refreshAthenaGlue();
              void mutate();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField label="Crawler name">
              <Input value={name} placeholder="sales-s3-crawler" onChange={({ detail }) => setName(detail.value)} />
            </FormField>
            <FormField label="Target database">
              <Select
                selectedOption={dbOptions.find((o) => o.value === databaseName) ?? { value: databaseName, label: databaseName }}
                options={dbOptions}
                onChange={({ detail }) => {
                  if (detail.selectedOption.value) setDatabaseName(detail.selectedOption.value);
                }}
              />
            </FormField>
            <FormField label="S3 target path">
              <SpaceBetween size="xs">
                <Input value={s3Target} placeholder="s3://my-bucket/events/" onChange={({ detail }) => setS3Target(detail.value)} />
                {bucketOptions.length > 0 && (
                  <Select
                    placeholder="Pick an S3 bucket"
                    selectedOption={null}
                    options={bucketOptions}
                    onChange={({ detail }) => {
                      if (detail.selectedOption.value) setS3Target(detail.selectedOption.value);
                    }}
                  />
                )}
              </SpaceBetween>
            </FormField>
            <FormField label="IAM role" description="Must trust glue.amazonaws.com.">
              <Select
                selectedOption={roleOptions.find((o) => o.value === roleArn) ?? roleOptions[0]}
                options={roleOptions}
                onChange={({ detail }) => setRoleArn(detail.selectedOption.value ?? "")}
              />
            </FormField>
            <FormField label="Description - optional">
              <Input value={description} onChange={({ detail }) => setDescription(detail.value)} />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      {confirmDelete && active && (
        <ConfirmModal
          visible
          title="Delete crawler"
          confirmLabel="Delete"
          onDismiss={() => setConfirmDelete(false)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/glue/crawlers?name=${encodeURIComponent(active.name)}`, { method: "DELETE" }),
              `Deleted crawler ${active.name}.`,
            );
            if (res.ok) {
              setSelected([]);
              setConfirmDelete(false);
              refreshAthenaGlue();
              void mutate();
            }
          }}
        >
          Delete crawler <b>{active.name}</b>?
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
