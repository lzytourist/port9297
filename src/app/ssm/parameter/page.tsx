"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import AttributeEditor from "@cloudscape-design/components/attribute-editor";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import { useApi } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { Field, S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { DeleteParametersModal, parameterCrumbs, parameterPath, refreshParameters } from "@/components/ssm";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { DEFAULT_SSM_KEY, labelsError, policySummary, type ParameterDetails, type ParameterVersion } from "@/lib/ssm";

export default function ParameterPage() {
  return (
    <Suspense>
      <Parameter />
    </Suspense>
  );
}

const keyLabel = (k?: string) => (!k || k === DEFAULT_SSM_KEY ? "alias/aws/ssm" : k);

function Parameter() {
  const params = useSearchParams();
  const router = useRouter();
  const name = params.get("name") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "overview");
  const [shown, setShown] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { data: p, error } = useApi<ParameterDetails>(name ? parameterPath(name, undefined, shown ? "&decrypt=1" : "") : null, { keepPreviousData: true });
  useBreadcrumbs(parameterCrumbs(name));
  if (error) return <Alert type="error" header="Couldn't load the parameter">{error.message}</Alert>;
  if (!p) return <StatusIndicator type="loading">Loading parameter</StatusIndicator>;
  const secure = p.type === "SecureString";
  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={() => setDeleting(true)}>Delete</Button>
            <Button onClick={() => router.push(`/ssm/edit?name=${encodeURIComponent(name)}`)}>Edit</Button>
          </SpaceBetween>
        }
      >
        {name}
      </Header>
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "overview",
            label: "Overview",
            content: (
              <SpaceBetween size="l">
                <Container header={<Header variant="h2">Parameter details</Header>}>
                  <ColumnLayout columns={3} variant="text-grid">
                    <SpaceBetween size="l">
                      <Field label="Name">{p.name}</Field>
                      <Field label="ARN">
                        <Box variant="code">{p.arn}</Box>
                      </Field>
                      <Field label="Description">{p.description || "-"}</Field>
                    </SpaceBetween>
                    <SpaceBetween size="l">
                      <Field label="Type">{p.type}</Field>
                      <Field label="Tier">{p.tier}</Field>
                      <Field label="Data type">{p.dataType}</Field>
                      {secure && <Field label="KMS key ID">{keyLabel(p.keyId)}</Field>}
                    </SpaceBetween>
                    <SpaceBetween size="l">
                      <Field label="Version">{p.version}</Field>
                      <Field label="Labels">{p.labels.length ? p.labels.join(", ") : "-"}</Field>
                      <Field label="Last modified date">{formatDate(p.lastModified)}</Field>
                      <Field label="Last modified user">{p.lastModifiedUser ?? "-"}</Field>
                    </SpaceBetween>
                  </ColumnLayout>
                </Container>
                <Container
                  header={
                    <Header variant="h2" actions={secure && <Button onClick={() => setShown(!shown)}>{shown ? "Hide" : "Show"}</Button>}>
                      Value
                    </Header>
                  }
                >
                  {secure && !shown ? <Box>******</Box> : <Box variant="code"><span style={{ whiteSpace: "pre-wrap", wordBreak: "break-all" }}>{p.value}</span></Box>}
                </Container>
                {p.tier === "Advanced" && (
                  <Table
                    items={p.policies}
                    header={<Header counter={`(${p.policies.length})`} description="Advanced parameters can expire, and can send EventBridge notifications.">Parameter policies</Header>}
                    empty={<Box textAlign="center" color="inherit">No policies. Choose Edit to add them.</Box>}
                    columnDefinitions={[
                      { id: "type", header: "Policy type", cell: (x) => x.type },
                      { id: "details", header: "Details", cell: (x) => policySummary(x.type, x.text) },
                      { id: "status", header: "Status", cell: (x) => x.status },
                    ]}
                  />
                )}
              </SpaceBetween>
            ),
          },
          { id: "history", label: "History", content: <History name={name} secure={secure} /> },
          { id: "tags", label: "Tags", content: <Tags p={p} /> },
        ]}
      />
      {deleting && <DeleteParametersModal names={[name]} onDismiss={() => setDeleting(false)} onDeleted={() => router.push("/ssm")} />}
    </SpaceBetween>
  );
}

function History({ name, secure }: { name: string; secure: boolean }) {
  const [shown, setShown] = useState(false);
  const { data, isLoading } = useApi<{ versions: ParameterVersion[] }>(parameterPath(name, "history", shown ? "&decrypt=1" : ""), { keepPreviousData: true });
  const [selected, setSelected] = useState<ParameterVersion[]>([]);
  const [managing, setManaging] = useState(false);
  const current = selected[0] ? data?.versions.find((v) => v.version === selected[0].version) : undefined;
  return (
    <>
      <Table
        selectionType="single"
        trackBy="version"
        selectedItems={current ? [current] : []}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        loading={isLoading}
        loadingText="Loading the history"
        items={data?.versions ?? []}
        wrapLines
        header={
          <Header
            counter={data ? `(${data.versions.length})` : undefined}
            description="Each change makes a new version. A label points at one version; read it as name:label."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                {secure && <Button onClick={() => setShown(!shown)}>{shown ? "Hide values" : "Show values"}</Button>}
                <Button disabled={!current} onClick={() => setManaging(true)}>
                  Manage labels
                </Button>
              </SpaceBetween>
            }
          >
            History
          </Header>
        }
        empty={<Box textAlign="center">No versions</Box>}
        columnDefinitions={[
          { id: "version", header: "Version", cell: (v) => v.version },
          { id: "modified", header: "Last modified date", cell: (v) => formatDate(v.lastModified) },
          { id: "user", header: "Modified by", cell: (v) => v.lastModifiedUser ?? "-" },
          { id: "value", header: "Value", cell: (v) => (secure && !shown ? "******" : v.value) },
          { id: "labels", header: "Labels", cell: (v) => (v.labels.length ? v.labels.join(", ") : "-") },
          { id: "description", header: "Description", cell: (v) => v.description || "-" },
          { id: "tier", header: "Tier", cell: (v) => v.tier },
          { id: "policies", header: "Policies", cell: (v) => (v.policies.length ? v.policies.join(", ") : "-") },
        ]}
      />
      {managing && current && <LabelsModal name={name} version={current} onDone={() => setManaging(false)} />}
    </>
  );
}

function LabelsModal({ name, version, onDone }: { name: string; version: ParameterVersion; onDone: () => void }) {
  const [labels, setLabels] = useState<string[]>(version.labels);
  return (
    <FormModal
      title={`Manage labels: version ${version.version}`}
      submitLabel="Save changes"
      problem={labelsError(labels.map((l) => l.trim()))}
      onDismiss={onDone}
      onSubmit={async (run) => {
        const r = await run(
          () => api<{ invalid: string[] }>(parameterPath(name, "labels"), { method: "PUT", body: JSON.stringify({ version: version.version, labels: labels.map((l) => l.trim()) }) }),
          (x) => (x.invalid.length ? `These labels weren't attached: ${x.invalid.join(", ")}.` : `The labels of version ${version.version} were saved.`),
          { inlineError: true },
        );
        if (r.ok) {
          await refreshParameters();
          onDone();
        }
        return r;
      }}
    >
      <SpaceBetween size="m">
        <Box>A label can be on only one version of a parameter: adding one that another version has moves it here.</Box>
        <AttributeEditor
          items={labels}
          addButtonText="Add new label"
          removeButtonText="Remove"
          empty="This version has no labels."
          onAddButtonClick={() => setLabels([...labels, ""])}
          onRemoveButtonClick={({ detail }) => setLabels(labels.filter((_, i) => i !== detail.itemIndex))}
          additionalInfo={`You can add up to ${10 - labels.length} more labels.`}
          disableAddButton={labels.length >= 10}
          definition={[
            {
              label: "Label",
              control: (l, i) => <Input value={l} placeholder="Enter a label" onChange={({ detail }) => setLabels(labels.map((x, j) => (j === i ? detail.value : x)))} />,
            },
          ]}
        />
      </SpaceBetween>
    </FormModal>
  );
}

function Tags({ p }: { p: ParameterDetails }) {
  const [editing, setEditing] = useState(false);
  const [tags, setTags] = useState(p.tags);
  return (
    <>
      <Table
        items={p.tags}
        header={
          <Header
            counter={`(${p.tags.length})`}
            actions={
              <Button
                onClick={() => {
                  setTags(p.tags);
                  setEditing(true);
                }}
              >
                Edit
              </Button>
            }
          >
            Tags
          </Header>
        }
        empty={<Box textAlign="center">No tags</Box>}
        columnDefinitions={[
          { id: "key", header: "Key", cell: (t) => t.key },
          { id: "value", header: "Value", cell: (t) => t.value || "-" },
        ]}
      />
      {editing && (
        <FormModal
          title="Edit tags"
          submitLabel="Save changes"
          size="large"
          problem={tags.some((t) => !t.key.trim()) ? "Enter a key for each tag." : new Set(tags.map((t) => t.key)).size !== tags.length ? "Each tag key can be used only once." : null}
          onDismiss={() => setEditing(false)}
          onSubmit={async (run) => {
            const r = await run(() => api(parameterPath(p.name, "tags"), { method: "PUT", body: JSON.stringify({ tags }) }), "The tags were saved.", { inlineError: true });
            if (r.ok) {
              await refreshParameters();
              setEditing(false);
            }
            return r;
          }}
        >
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </FormModal>
      )}
    </>
  );
}
