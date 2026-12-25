"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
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
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction } from "@/components/PageChrome";
import { FormModal } from "@/components/secrets";
import { ExecutionStatusBadge, q, refreshSfn, StartExecutionModal } from "@/components/sfn";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { groupHref } from "@/lib/logs";
import { aliasError, executionHref, isTerminal, type AliasDetails, type AliasForm, type ExecutionSummary, type StateMachineDetails, type VersionDetails } from "@/lib/sfn";

const STATUS_FILTERS = [
  { value: "", label: "Any status" },
  { value: "RUNNING", label: "Running" },
  { value: "SUCCEEDED", label: "Succeeded" },
  { value: "FAILED", label: "Failed" },
  { value: "TIMED_OUT", label: "Timed out" },
  { value: "ABORTED", label: "Aborted" },
  { value: "PENDING_REDRIVE", label: "Pending redrive" },
];

const versionLabel = (arn?: string) => (arn ? `Version ${arn.split(":")[7]}` : undefined);

export function ExecutionsTab({ m }: { m: StateMachineDetails }) {
  const router = useRouter();
  const run = useAction();
  const [status, setStatus] = useState("");
  const [stopping, setStopping] = useState(false);
  const { data, isLoading, mutate } = useApi<{ executions: ExecutionSummary[] }>(`/api/stepfunctions/executions${q(m.arn)}${status ? `&status=${status}` : ""}`, {
    refreshInterval: (d?: { executions: ExecutionSummary[] }) => (d?.executions.some((e) => !isTerminal(e.status)) ? 2000 : 0),
  });
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount, actions } = useCollection(data?.executions ?? [], {
    filtering: { empty: <Box textAlign="center">No executions</Box>, noMatch: <Box textAlign="center">No executions match</Box> },
    pagination: { pageSize: 25 },
    selection: { trackBy: "arn" },
  });
  const selected = collectionProps.selectedItems?.[0];
  if (m.type === "EXPRESS")
    return (
      <Box padding="l" textAlign="center" color="text-body-secondary">
        Express workflows don&apos;t keep execution history.{" "}
        {m.logGroupArn ? (
          <>
            Their executions are logged to <ConsoleLink href={groupHref(m.logGroupArn.split(":log-group:")[1].replace(/:\*$/, ""))}>{m.logGroupArn.split(":log-group:")[1].replace(/:\*$/, "")}</ConsoleLink>.
          </>
        ) : (
          "Turn on logging to see executions in CloudWatch Logs."
        )}
      </Box>
    );
  return (
    <>
      <Table
        {...collectionProps}
        selectionType="single"
        trackBy="arn"
        loading={isLoading}
        items={items}
        header={
          <Header
            counter={data ? `(${data.executions.length})` : undefined}
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh executions" onClick={() => mutate()} />
                <Button disabled={!selected} onClick={() => router.push(executionHref(selected!.arn))}>
                  View details
                </Button>
                <Button disabled={!selected || isTerminal(selected.status)} onClick={() => setStopping(true)}>
                  Stop execution
                </Button>
              </SpaceBetween>
            }
          >
            Executions
          </Header>
        }
        filter={
          <SpaceBetween direction="horizontal" size="xs">
            <TextFilter {...filterProps} filteringPlaceholder="Search executions" countText={`${filteredItemsCount} matches`} />
            <Select ariaLabel="Status" selectedOption={STATUS_FILTERS.find((s) => s.value === status)!} options={STATUS_FILTERS} onChange={({ detail }) => setStatus(detail.selectedOption.value!)} />
          </SpaceBetween>
        }
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (e) => <ConsoleLink href={executionHref(e.arn)}>{e.name}</ConsoleLink> },
          { id: "status", header: "Status", cell: (e) => <ExecutionStatusBadge status={e.status} /> },
          { id: "started", header: "Started", cell: (e) => formatDate(e.startedAt) },
          { id: "end", header: "End time", cell: (e) => (e.stoppedAt ? formatDate(e.stoppedAt) : "-") },
          { id: "version", header: "Version or alias", cell: (e) => (e.aliasArn ? `Alias ${e.aliasArn.split(":")[7]}` : (versionLabel(e.versionArn) ?? "-")) },
          { id: "redrive", header: "Redrive count", cell: (e) => e.redriveCount },
        ]}
      />
      {stopping && selected && (
        <ConfirmModal
          visible
          title="Stop execution?"
          confirmLabel="Stop"
          onDismiss={() => setStopping(false)}
          onConfirm={async () => {
            const r = await run(() => api(`/api/stepfunctions/execution${q(selected.arn)}`, { method: "POST", body: JSON.stringify({ action: "stop" }) }), `Stopped execution ${selected.name}.`);
            setStopping(false);
            if (r.ok) {
              actions.setSelectedItems([]);
              await refreshSfn();
            }
          }}
        >
          Execution <b>{selected.name}</b> stops with status Aborted.
        </ConfirmModal>
      )}
    </>
  );
}

export function VersionsTab({ m }: { m: StateMachineDetails }) {
  const run = useAction();
  const versions = useApi<{ versions: VersionDetails[] }>(`/api/stepfunctions/versions${q(m.arn)}`);
  const aliases = useApi<{ aliases: AliasDetails[] }>(`/api/stepfunctions/aliases${q(m.arn)}`);
  const [selected, setSelected] = useState<VersionDetails[]>([]);
  const [modal, setModal] = useState<"publish" | "delete" | "start" | null>(null);
  const [description, setDescription] = useState("");
  const current = selected[0];
  const usedBy = (v: VersionDetails) => (aliases.data?.aliases ?? []).filter((a) => a.routing.some((r) => r.versionArn === v.arn)).map((a) => a.name);
  return (
    <>
      <Table
        selectionType="single"
        trackBy="arn"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        loading={versions.isLoading}
        items={versions.data?.versions ?? []}
        header={
          <Header
            counter={versions.data ? `(${versions.data.versions.length})` : undefined}
            description="A version is a read-only snapshot of the definition and role. Aliases route executions to versions."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!current} onClick={() => setModal("start")}>
                  Start execution
                </Button>
                <Button disabled={!current} onClick={() => setModal("delete")}>
                  Delete
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    setDescription("");
                    setModal("publish");
                  }}
                >
                  Publish version
                </Button>
              </SpaceBetween>
            }
          >
            Versions
          </Header>
        }
        empty={<Box textAlign="center">No versions</Box>}
        columnDefinitions={[
          { id: "version", header: "Version", cell: (v) => v.version },
          { id: "description", header: "Description", cell: (v) => v.description || "-" },
          { id: "aliases", header: "Aliases", cell: (v) => usedBy(v).join(", ") || "-" },
          { id: "created", header: "Creation date", cell: (v) => formatDate(v.createdAt) },
        ]}
      />
      {modal === "publish" && (
        <FormModal
          title="Publish version"
          submitLabel="Publish version"
          problem={description.length > 256 ? "A description can have up to 256 characters." : null}
          onDismiss={() => setModal(null)}
          onSubmit={(x) =>
            x(() => api(`/api/stepfunctions/versions${q(m.arn)}`, { method: "POST", body: JSON.stringify({ description }) }), "Successfully published a version.", { inlineError: true }).then(async (r) => {
              if (r.ok) {
                setModal(null);
                await refreshSfn();
              }
              return r;
            })
          }
        >
          <FormField label="Description - optional" description="The version is a snapshot of the current definition, role, logging and tracing.">
            <Input value={description} onChange={({ detail }) => setDescription(detail.value)} />
          </FormField>
        </FormModal>
      )}
      {modal === "delete" && current && (
        <ConfirmModal
          visible
          title={`Delete version ${current.version}?`}
          confirmLabel="Delete"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const r = await run(() => api(`/api/stepfunctions/versions${q(current.arn)}`, { method: "DELETE" }), `Deleted version ${current.version}.`);
            setModal(null);
            if (r.ok) {
              setSelected([]);
              await refreshSfn();
            }
          }}
        >
          {usedBy(current).length ? `Aliases route to this version: ${usedBy(current).join(", ")}. Change them first.` : "Executions of this version keep running."}
        </ConfirmModal>
      )}
      {modal === "start" && current && <StartExecutionModal arn={current.arn} type={m.type} onDismiss={() => setModal(null)} />}
    </>
  );
}

export function AliasesTab({ m }: { m: StateMachineDetails }) {
  const run = useAction();
  const aliases = useApi<{ aliases: AliasDetails[] }>(`/api/stepfunctions/aliases${q(m.arn)}`);
  const versions = useApi<{ versions: VersionDetails[] }>(`/api/stepfunctions/versions${q(m.arn)}`);
  const [selected, setSelected] = useState<AliasDetails[]>([]);
  const [modal, setModal] = useState<"create" | "edit" | "delete" | "start" | null>(null);
  const [form, setForm] = useState<AliasForm>({ name: "", description: "", routing: [] });
  const current = selected[0] ? aliases.data?.aliases.find((a) => a.arn === selected[0].arn) : undefined;
  const options = (versions.data?.versions ?? []).map((v) => ({ value: v.arn, label: `Version ${v.version}`, description: v.description }));
  const setRoute = (i: number, patch: Partial<AliasForm["routing"][number]>) => setForm({ ...form, routing: form.routing.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  return (
    <>
      <Table
        selectionType="single"
        trackBy="arn"
        selectedItems={current ? [current] : []}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        loading={aliases.isLoading}
        items={aliases.data?.aliases ?? []}
        header={
          <Header
            counter={aliases.data ? `(${aliases.data.aliases.length})` : undefined}
            description="An alias points to one version, or splits executions between two."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!current} onClick={() => setModal("start")}>
                  Start execution
                </Button>
                <Button disabled={!current} onClick={() => setModal("delete")}>
                  Delete
                </Button>
                <Button
                  disabled={!current}
                  onClick={() => {
                    setForm({ name: current!.name, description: current!.description ?? "", routing: current!.routing.map((r) => ({ versionArn: r.versionArn, weight: String(r.weight) })) });
                    setModal("edit");
                  }}
                >
                  Edit
                </Button>
                <Button
                  variant="primary"
                  disabled={!options.length}
                  onClick={() => {
                    setForm({ name: "", description: "", routing: [{ versionArn: options[0]?.value ?? "", weight: "100" }] });
                    setModal("create");
                  }}
                >
                  Create alias
                </Button>
              </SpaceBetween>
            }
          >
            Aliases
          </Header>
        }
        empty={<Box textAlign="center">{options.length ? "No aliases" : "No aliases. Publish a version first: aliases point to versions."}</Box>}
        columnDefinitions={[
          { id: "name", header: "Name", cell: (a) => a.name },
          { id: "routing", header: "Routing", cell: (a) => a.routing.map((r) => `${versionLabel(r.versionArn)}: ${r.weight}%`).join(", ") },
          { id: "description", header: "Description", cell: (a) => a.description || "-" },
          { id: "updated", header: "Last updated", cell: (a) => formatDate(a.updatedAt) },
        ]}
      />
      {(modal === "create" || modal === "edit") && (
        <FormModal
          title={modal === "create" ? "Create alias" : `Edit alias ${current?.name}`}
          submitLabel={modal === "create" ? "Create alias" : "Save"}
          size="large"
          problem={aliasError(form, modal === "edit")}
          onDismiss={() => setModal(null)}
          onSubmit={(x) =>
            x(
              () =>
                modal === "create"
                  ? api(`/api/stepfunctions/aliases${q(m.arn)}`, { method: "POST", body: JSON.stringify({ form }) })
                  : api(`/api/stepfunctions/aliases${q(current!.arn)}`, { method: "PATCH", body: JSON.stringify({ form }) }),
              modal === "create" ? `Successfully created alias ${form.name}.` : `Successfully updated alias ${form.name}.`,
              { inlineError: true },
            ).then(async (r) => {
              if (r.ok) {
                setModal(null);
                await refreshSfn();
              }
              return r;
            })
          }
        >
          <SpaceBetween size="l">
            <FormField label="Name" constraintText="Up to 80 characters, not only numbers.">
              <Input value={form.name} disabled={modal === "edit"} onChange={({ detail }) => setForm({ ...form, name: detail.value })} />
            </FormField>
            <FormField label="Description - optional">
              <Input value={form.description} onChange={({ detail }) => setForm({ ...form, description: detail.value })} />
            </FormField>
            <FormField label="Routing configuration" description="The share of executions each version gets. The weights add up to 100.">
              <SpaceBetween size="s">
                {form.routing.map((r, i) => (
                  <SpaceBetween key={i} direction="horizontal" size="xs">
                    <Select ariaLabel={`Version ${i + 1}`} selectedOption={options.find((o) => o.value === r.versionArn) ?? null} options={options} onChange={({ detail }) => setRoute(i, { versionArn: detail.selectedOption.value! })} />
                    <Input ariaLabel={`Weight ${i + 1}`} type="number" value={r.weight} onChange={({ detail }) => setRoute(i, { weight: detail.value })} />
                    {form.routing.length > 1 && (
                      <Button onClick={() => setForm({ ...form, routing: form.routing.filter((_, j) => j !== i).map((x) => ({ ...x, weight: "100" })) })}>Remove</Button>
                    )}
                  </SpaceBetween>
                ))}
                {form.routing.length < 2 && (
                  <Button
                    disabled={options.length < 2}
                    onClick={() => setForm({ ...form, routing: [{ ...form.routing[0], weight: "50" }, { versionArn: options.find((o) => o.value !== form.routing[0]?.versionArn)?.value ?? "", weight: "50" }] })}
                  >
                    Add version
                  </Button>
                )}
              </SpaceBetween>
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}
      {modal === "delete" && current && (
        <ConfirmModal
          visible
          title={`Delete alias ${current.name}?`}
          confirmLabel="Delete"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const r = await run(() => api(`/api/stepfunctions/aliases${q(current.arn)}`, { method: "DELETE" }), `Deleted alias ${current.name}.`);
            setModal(null);
            if (r.ok) {
              setSelected([]);
              await refreshSfn();
            }
          }}
        >
          Anything that starts executions through this alias stops working.
        </ConfirmModal>
      )}
      {modal === "start" && current && <StartExecutionModal arn={current.arn} type={m.type} onDismiss={() => setModal(null)} />}
    </>
  );
}
