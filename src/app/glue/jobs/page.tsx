"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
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
import { copyable, glueCrumbs, GlueStateBadge, refreshAthenaGlue } from "@/components/athena-glue";
import { api } from "@/lib/api";
import {
  glueJobFormError,
  type GlueJobItem,
  type GlueJobRunItem,
} from "@/lib/athena-glue";
import { formatDate } from "@/lib/format";

interface JobOptions {
  buckets: { name: string }[];
  roles: { name: string; arn: string }[];
}

export default function GlueJobsPage() {
  useBreadcrumbs(glueCrumbs({ text: "ETL jobs", href: "/glue/jobs" }));
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const { data: jobs = [], isLoading, mutate: mutateJobs } = useApi<GlueJobItem[]>("/api/glue/jobs");
  const { data: opts } = useApi<JobOptions>("/api/glue/jobs?options=1");

  const [selected, setSelected] = useState<GlueJobItem[]>([]);
  const active = selected[0];

  const { data: runs = [], isLoading: loadingRuns, mutate: mutateRuns } = useApi<GlueJobRunItem[]>(
    active ? `/api/glue/jobs?runs=${encodeURIComponent(active.name)}` : null,
  );

  const [createOpen, setCreateOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [scriptLocation, setScriptLocation] = useState("");
  const [roleArn, setRoleArn] = useState("");
  const [workerType, setWorkerType] = useState<"Standard" | "G.1X" | "G.2X">("G.1X");
  const [workers, setWorkers] = useState("2");

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(jobs, {
    filtering: {
      filteringFunction: (j, q) =>
        j.name.toLowerCase().includes(q.toLowerCase()) ||
        j.scriptLocation.toLowerCase().includes(q.toLowerCase()),
    },
    pagination: { pageSize: 15 },
  });

  const openCreate = () => {
    setName("");
    setDescription("");
    setScriptLocation(opts?.buckets[0] ? `s3://${opts.buckets[0].name}/scripts/etl.py` : "s3://port9297-datalake-demo/scripts/etl.py");
    setRoleArn("");
    setWorkerType("G.1X");
    setWorkers("2");
    setCreateOpen(true);
  };

  const handleStartRun = async () => {
    if (!active) return;
    setBusy(true);
    const res = await run(
      () =>
        api<{ jobRunId: string }>("/api/glue/jobs", {
          method: "POST",
          body: JSON.stringify({ kind: "start-run", name: active.name }),
        }),
      (r) => `Started job run ${r.jobRunId} for ${active.name}.`,
    );
    setBusy(false);
    if (res.ok) {
      void mutateRuns();
    }
  };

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
            counter={`(${jobs.length})`}
            description="Configure Spark/Python ETL jobs and track job run executions."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutateJobs()} />
                <Button disabled={!active} loading={busy} onClick={() => void handleStartRun()}>
                  Run job
                </Button>
                <Button disabled={!active} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={openCreate}>
                  Create job
                </Button>
              </SpaceBetween>
            }
          >
            ETL jobs
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find ETL jobs"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        empty={
          <Box textAlign="center" color="inherit" padding="l">
            <b>No ETL jobs</b>
            <Box variant="p" color="text-body-secondary">
              Create a Glue ETL job and trigger runs directly from this console.
            </Box>
            <Button onClick={openCreate}>Create job</Button>
          </Box>
        }
        columnDefinitions={[
          { id: "name", header: "Job name", cell: (j) => <b>{j.name}</b> },
          { id: "version", header: "Glue version", cell: (j) => j.glueVersion },
          { id: "workers", header: "Workers", cell: (j) => `${j.numberOfWorkers} × ${j.workerType}` },
          { id: "script", header: "Script location", cell: (j) => j.scriptLocation || "-" },
          { id: "created", header: "Created", cell: (j) => (j.createdAt ? formatDate(j.createdAt) : "-") },
        ]}
      />

      {active && (
        <Table
          loading={loadingRuns}
          items={runs}
          header={
            <Header
              variant="h2"
              counter={`(${runs.length})`}
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Button iconName="refresh" ariaLabel="Refresh runs" onClick={() => void mutateRuns()} />
                  <Button variant="primary" loading={busy} onClick={() => void handleStartRun()}>
                    Run job
                  </Button>
                </SpaceBetween>
              }
            >
              Job runs: {active.name}
            </Header>
          }
          empty={
            <Box textAlign="center" color="inherit" padding="m">
              No runs yet for <b>{active.name}</b>. Click <b>Run job</b> to start one.
            </Box>
          }
          columnDefinitions={[
            { id: "id", header: "Run ID", cell: (r) => copyable(r.id, "Job run ID") },
            { id: "state", header: "State", cell: (r) => <GlueStateBadge state={r.state} /> },
            { id: "started", header: "Started", cell: (r) => (r.startedOn ? formatDate(r.startedOn) : "-") },
            { id: "execTime", header: "Duration", cell: (r) => `${r.executionTimeSeconds}s` },
            { id: "err", header: "Error", cell: (r) => r.errorMessage || "-" },
          ]}
        />
      )}

      {createOpen && (
        <FormModal
          title="Create ETL job"
          submitLabel="Create job"
          size="large"
          problem={glueJobFormError({ name, scriptLocation })}
          onDismiss={() => setCreateOpen(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/glue/jobs", {
                  method: "POST",
                  body: JSON.stringify({
                    kind: "create",
                    name,
                    description,
                    scriptLocation,
                    roleArn: roleArn || undefined,
                    workerType,
                    numberOfWorkers: Number(workers) || 2,
                  }),
                }),
              `Created Glue ETL job ${name.trim()}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setCreateOpen(false);
              refreshAthenaGlue();
              void mutateJobs();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField label="Job name">
              <Input value={name} placeholder="transform-orders" onChange={({ detail }) => setName(detail.value)} />
            </FormField>
            <FormField label="Script S3 location">
              <Input
                value={scriptLocation}
                placeholder="s3://my-bucket/scripts/etl.py"
                onChange={({ detail }) => setScriptLocation(detail.value)}
              />
            </FormField>
            <FormField label="IAM role">
              <Select
                selectedOption={roleOptions.find((o) => o.value === roleArn) ?? roleOptions[0]}
                options={roleOptions}
                onChange={({ detail }) => setRoleArn(detail.selectedOption.value ?? "")}
              />
            </FormField>
            <ColumnLayout columns={2}>
              <FormField label="Worker type">
                <Select
                  selectedOption={{ value: workerType, label: workerType }}
                  options={[
                    { value: "G.1X", label: "G.1X" },
                    { value: "G.2X", label: "G.2X" },
                    { value: "Standard", label: "Standard" },
                  ]}
                  onChange={({ detail }) =>
                    setWorkerType((detail.selectedOption.value as "Standard" | "G.1X" | "G.2X") ?? "G.1X")
                  }
                />
              </FormField>
              <FormField label="Number of workers">
                <Input type="number" value={workers} onChange={({ detail }) => setWorkers(detail.value)} />
              </FormField>
            </ColumnLayout>
            <FormField label="Description - optional">
              <Input value={description} onChange={({ detail }) => setDescription(detail.value)} />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      {confirmDelete && active && (
        <ConfirmModal
          visible
          title="Delete ETL job"
          confirmLabel="Delete"
          onDismiss={() => setConfirmDelete(false)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/glue/jobs?name=${encodeURIComponent(active.name)}`, { method: "DELETE" }),
              `Deleted ETL job ${active.name}.`,
            );
            if (res.ok) {
              setSelected([]);
              setConfirmDelete(false);
              refreshAthenaGlue();
              void mutateJobs();
            }
          }}
        >
          Delete ETL job <b>{active.name}</b>?
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
