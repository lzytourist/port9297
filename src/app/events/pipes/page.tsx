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
import Textarea from "@cloudscape-design/components/textarea";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { eventsCrumbs } from "@/components/events";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import {
  pipeHref,
  pipeSourceSelectOptions,
  PipeStateBadge,
  refreshSchedulerPipes,
  TargetArnLink,
  targetSelectOptions,
} from "@/components/scheduler-pipes";
import { api } from "@/lib/api";
import { s3TagsError } from "@/lib/s3";
import {
  isPipeTransitioning,
  pipeFormError,
  STARTER_PIPE_FILTERS,
  type ConnectableResourceGroup,
  type PipeItem,
  type TagPair,
} from "@/lib/scheduler-pipes";

export default function EventBridgePipesPage() {
  useBreadcrumbs(eventsCrumbs({ text: "Pipes", href: "/events/pipes" }));
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const { data: pipes = [], isLoading, mutate } = useApi<PipeItem[]>("/api/events/pipes", {
    refreshInterval: (list) => (list?.some((p) => isPipeTransitioning(p.currentState)) ? 2000 : 0),
  });
  const { data: resources } = useApi<ConnectableResourceGroup>("/api/events/pipes?options=1");

  const [selected, setSelected] = useState<PipeItem[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Create form state
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [sourceArn, setSourceArn] = useState("");
  const [batchSize, setBatchSize] = useState("1");
  const [startingPosition, setStartingPosition] = useState<"LATEST" | "TRIM_HORIZON">("LATEST");
  const [filterJson, setFilterJson] = useState("");
  const [enrichmentArn, setEnrichmentArn] = useState("");
  const [targetArn, setTargetArn] = useState("");
  const [targetInputTemplate, setTargetInputTemplate] = useState("");
  const [roleArn, setRoleArn] = useState("");
  const [tags, setTags] = useState<TagPair[]>([]);

  const { items, filteredItemsCount, collectionProps, filterProps, paginationProps } = useCollection(pipes, {
    filtering: {
      filteringFunction: (p, q) =>
        p.name.toLowerCase().includes(q.toLowerCase()) ||
        p.sourceArn.toLowerCase().includes(q.toLowerCase()) ||
        p.targetArn.toLowerCase().includes(q.toLowerCase()),
    },
    pagination: { pageSize: 20 },
  });

  const active = selected[0];
  const sourceGroups = pipeSourceSelectOptions(resources);
  const targetGroups = targetSelectOptions(resources);
  const enrichmentOptions = [
    { value: "", label: "None (pass through)" },
    ...(resources?.functions ?? []).map((f) => ({ value: f.arn, label: f.name, description: f.arn })),
  ];
  const roleOptions = [
    { value: "", label: "Auto-create Port9297EventBridgeExecRole (recommended)" },
    ...(resources?.roles ?? []).map((r) => ({ value: r.arn, label: r.name, description: r.arn })),
  ];

  const openCreate = () => {
    setName("");
    setDescription("");
    setSourceArn(resources?.queues[0]?.arn ?? resources?.kinesisStreams[0]?.arn ?? "");
    setBatchSize("1");
    setStartingPosition("LATEST");
    setFilterJson("");
    setEnrichmentArn("");
    setTargetArn(resources?.queues[1]?.arn ?? resources?.topics[0]?.arn ?? resources?.functions[0]?.arn ?? "");
    setTargetInputTemplate("");
    setRoleArn("");
    setTags([]);
    setCreateOpen(true);
  };

  const togglePipe = async (kind: "start" | "stop") => {
    if (!active) return;
    setBusy(true);
    const res = await run(
      () =>
        api("/api/events/pipes", {
          method: "POST",
          body: JSON.stringify({ kind, name: active.name }),
        }),
      kind === "start" ? `Starting pipe ${active.name}.` : `Stopping pipe ${active.name}.`,
    );
    setBusy(false);
    if (res.ok) {
      refreshSchedulerPipes();
      void mutate();
    }
  };

  const filterPatterns = filterJson.trim() ? [filterJson.trim()] : [];
  const createProblem =
    pipeFormError({ name, sourceArn, targetArn, filterPatterns }) ?? s3TagsError(tags, 50);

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
            counter={`(${pipes.length})`}
            description="Point-to-point integrations connecting SQS, Kinesis, and DynamoDB Streams to targets with optional filtering and live Lambda enrichment."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutate()} />
                <Button
                  disabled={!active || active.currentState === "RUNNING" || isPipeTransitioning(active.currentState)}
                  loading={busy}
                  onClick={() => void togglePipe("start")}
                >
                  Start
                </Button>
                <Button
                  disabled={!active || active.currentState === "STOPPED" || isPipeTransitioning(active.currentState)}
                  loading={busy}
                  onClick={() => void togglePipe("stop")}
                >
                  Stop
                </Button>
                <Button disabled={!active} onClick={() => setConfirmDelete(true)}>
                  Delete
                </Button>
                <Button variant="primary" onClick={openCreate}>
                  Create pipe
                </Button>
              </SpaceBetween>
            }
          >
            Pipes
          </Header>
        }
        filter={
          <TextFilter
            {...filterProps}
            filteringPlaceholder="Find pipes"
            countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
          />
        }
        pagination={<Pagination {...paginationProps} />}
        empty={
          <Box textAlign="center" color="inherit" padding="l">
            <b>No pipes</b>
            <Box variant="p" color="text-body-secondary">
              Connect an SQS queue, Kinesis stream, or DynamoDB stream directly to a target with optional Lambda enrichment.
            </Box>
            <Button onClick={openCreate}>Create pipe</Button>
          </Box>
        }
        columnDefinitions={[
          { id: "name", header: "Pipe name", cell: (p) => <ConsoleLink href={pipeHref(p.name)}>{p.name}</ConsoleLink> },
          { id: "state", header: "Status", cell: (p) => <PipeStateBadge state={p.currentState} /> },
          { id: "source", header: "Source", cell: (p) => <TargetArnLink arn={p.sourceArn} /> },
          {
            id: "enrichment",
            header: "Enrichment",
            cell: (p) => (p.enrichmentArn ? <TargetArnLink arn={p.enrichmentArn} /> : <Box color="text-body-secondary">None</Box>),
          },
          { id: "target", header: "Target", cell: (p) => <TargetArnLink arn={p.targetArn} /> },
        ]}
      />

      {createOpen && (
        <FormModal
          title="Create pipe"
          submitLabel="Create pipe"
          size="large"
          problem={createProblem}
          onDismiss={() => setCreateOpen(false)}
          onSubmit={async (runModal) => {
            const res = await runModal(
              () =>
                api("/api/events/pipes", {
                  method: "POST",
                  body: JSON.stringify({
                    kind: "create",
                    name,
                    description,
                    desiredState: "RUNNING",
                    sourceArn,
                    batchSize: Number(batchSize) || 1,
                    startingPosition,
                    filterPatterns,
                    enrichmentArn: enrichmentArn || undefined,
                    targetArn,
                    targetInputTemplate: targetInputTemplate || undefined,
                    roleArn: roleArn || undefined,
                    tags,
                  }),
                }),
              `Created pipe ${name.trim()}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setCreateOpen(false);
              refreshSchedulerPipes();
              void mutate();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <ColumnLayout columns={2}>
              <FormField label="Pipe name">
                <Input value={name} placeholder="orders-sqs-pipe" onChange={({ detail }) => setName(detail.value)} />
              </FormField>
              <FormField label="Description - optional">
                <Input value={description} onChange={({ detail }) => setDescription(detail.value)} />
              </FormField>
            </ColumnLayout>

            <FormField label="1. Source" description="SQS queue, Kinesis data stream, or DynamoDB stream.">
              <Select
                placeholder="Choose a source"
                empty="No sources found. Create an SQS queue or Kinesis stream first."
                filteringType="auto"
                selectedOption={
                  sourceGroups
                    .flatMap((g) => g.options)
                    .find((o) => o.value === sourceArn) ?? (sourceArn ? { value: sourceArn, label: sourceArn } : null)
                }
                options={sourceGroups}
                onChange={({ detail }) => setSourceArn(detail.selectedOption.value ?? "")}
              />
            </FormField>

            <ColumnLayout columns={2}>
              <FormField label="Batch size">
                <Input type="number" value={batchSize} onChange={({ detail }) => setBatchSize(detail.value)} />
              </FormField>
              {(sourceArn.includes(":kinesis:") || sourceArn.includes(":dynamodb:")) && (
                <FormField label="Starting position">
                  <Select
                    selectedOption={{ value: startingPosition, label: startingPosition }}
                    options={[
                      { value: "LATEST", label: "LATEST" },
                      { value: "TRIM_HORIZON", label: "TRIM_HORIZON" },
                    ]}
                    onChange={({ detail }) =>
                      setStartingPosition(detail.selectedOption.value === "TRIM_HORIZON" ? "TRIM_HORIZON" : "LATEST")
                    }
                  />
                </FormField>
              )}
            </ColumnLayout>

            <FormField
              label="2. Filtering (JSON event pattern) - optional"
              description="Leave blank to forward all events. Note: SQS record body is a JSON string."
              secondaryControl={
                <Select
                  placeholder="Load sample filter"
                  selectedOption={null}
                  options={STARTER_PIPE_FILTERS.map((f) => ({ value: f.id, label: f.label }))}
                  onChange={({ detail }) => {
                    const found = STARTER_PIPE_FILTERS.find((f) => f.id === detail.selectedOption.value);
                    if (found) setFilterJson(found.pattern);
                  }}
                />
              }
            >
              <Textarea rows={3} value={filterJson} placeholder='{"eventSource": ["aws:sqs"]}' onChange={({ detail }) => setFilterJson(detail.value)} />
            </FormField>

            <FormField label="3. Enrichment (Lambda function) - optional" description="Transform or enrich each batch before delivery to the target.">
              <Select
                selectedOption={enrichmentOptions.find((o) => o.value === enrichmentArn) ?? enrichmentOptions[0]}
                options={enrichmentOptions}
                onChange={({ detail }) => setEnrichmentArn(detail.selectedOption.value ?? "")}
              />
            </FormField>

            <FormField label="4. Target">
              <Select
                placeholder="Choose a target"
                empty="No targets found."
                filteringType="auto"
                selectedOption={
                  targetGroups
                    .flatMap((g) => g.options)
                    .find((o) => o.value === targetArn) ?? (targetArn ? { value: targetArn, label: targetArn } : null)
                }
                options={targetGroups}
                onChange={({ detail }) => setTargetArn(detail.selectedOption.value ?? "")}
              />
            </FormField>

            <FormField label="Target input template - optional" description="Optional transformer template, e.g. {'body': <$.body>}.">
              <Input value={targetInputTemplate} onChange={({ detail }) => setTargetInputTemplate(detail.value)} />
            </FormField>

            <FormField label="Execution role">
              <Select
                selectedOption={roleOptions.find((o) => o.value === roleArn) ?? roleOptions[0]}
                options={roleOptions}
                onChange={({ detail }) => setRoleArn(detail.selectedOption.value ?? "")}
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
          title="Delete pipe"
          confirmLabel="Delete"
          onDismiss={() => setConfirmDelete(false)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/events/pipes?name=${encodeURIComponent(active.name)}`, { method: "DELETE" }),
              `Deleted pipe ${active.name}.`,
            );
            if (res.ok) {
              setSelected([]);
              setConfirmDelete(false);
              refreshSchedulerPipes();
              void mutate();
            }
          }}
        >
          Delete pipe <b>{active.name}</b>?
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}
