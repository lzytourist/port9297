"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import Textarea from "@cloudscape-design/components/textarea";
import CodeBlock from "@/components/CodeBlock";
import CodeEditor from "@/components/CodeEditor";
import ConfirmModal from "@/components/ConfirmModal";
import { useInstance } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { Field, S3TagsEditor } from "@/components/s3";
import { DeleteSecretModal, FormModal, KmsKeySelect, refreshSecrets, ReplicaEditor, RotationFields, secretCrumbs, secretPath, useSecret, ValueEditor } from "@/components/secrets";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { regionName } from "@/lib/regions";
import {
  DEFAULT_KEY,
  policyError,
  replicasError,
  rotationError,
  rotationFormFrom,
  scheduleLabel,
  tagsError,
  valueError,
  valueFormFrom,
  type ReplicaInput,
  type SecretDetails,
  type SecretValue,
  type ValueForm,
} from "@/lib/secrets";

export default function SecretPage() {
  return (
    <Suspense>
      <Secret />
    </Suspense>
  );
}

const pretty = (json?: string) => {
  try {
    return json ? JSON.stringify(JSON.parse(json), null, 2) : "";
  } catch {
    return json ?? "";
  }
};

const keyLabel = (k?: string) => (!k || k === DEFAULT_KEY || k === "DefaultEncryptionKey" ? "aws/secretsmanager" : k);

type Modal = "description" | "key" | "delete" | "restore" | "policy" | "rotation" | "rotate" | "tags" | "replicate" | "remove-replica" | "promote" | null;

function Secret() {
  const params = useSearchParams();
  const name = params.get("name") ?? "";
  const run = useAction();
  const { region } = useInstance();
  const [tab, setTab] = useState(params.get("tab") ?? "overview");
  const [modal, setModal] = useState<Modal>(null);
  const [replica, setReplica] = useState<string | null>(null);
  const { data: s, error, isLoading, mutate } = useSecret(name);
  useBreadcrumbs(secretCrumbs(name));
  if (isLoading) return <StatusIndicator type="loading">Loading secret</StatusIndicator>;
  if (error || !s) return <Alert type="error" header="Couldn't load the secret">{error?.message}</Alert>;
  const deleted = !!s.deletedDate;
  const isReplica = !!s.primaryRegion && s.primaryRegion !== region;
  const close = async () => {
    setModal(null);
    await Promise.all([mutate(), refreshSecrets(name)]);
  };
  const ok = (r: { ok: boolean }) => (r.ok ? close().then(() => r) : r);
  return (
    <SpaceBetween size="l">
      <Header variant="h1">{name}</Header>
      {deleted && (
        <Alert
          type="warning"
          header="This secret is scheduled for deletion"
          action={<Button onClick={() => setModal("restore")}>Cancel deletion</Button>}
        >
          Deletion was scheduled on {formatDate(s.deletedDate)}. Until the waiting period ends, applications can&apos;t retrieve the secret, and you can cancel the deletion.
        </Alert>
      )}
      {isReplica && (
        <Alert type="info" header={`This secret is a replica of the secret in ${regionName(s.primaryRegion!)}`} action={<Button onClick={() => setModal("promote")}>Promote to standalone secret</Button>}>
          Change it in the primary Region: the replica is read-only and kept in sync.
        </Alert>
      )}
      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "overview",
            label: "Overview",
            content: (
              <SpaceBetween size="l">
                <Container
                  header={
                    <Header
                      variant="h2"
                      actions={
                        <ButtonDropdown
                          disabled={isReplica}
                          items={[
                            { id: "description", text: "Edit description", disabled: deleted },
                            { id: "key", text: "Edit encryption key", disabled: deleted },
                            deleted ? { id: "restore", text: "Cancel deletion" } : { id: "delete", text: "Delete secret" },
                          ]}
                          onItemClick={({ detail }) => setModal(detail.id as Modal)}
                        >
                          Actions
                        </ButtonDropdown>
                      }
                    >
                      Secret details
                    </Header>
                  }
                >
                  <ColumnLayout columns={2} variant="text-grid">
                    <Field label="Encryption key">{keyLabel(s.kmsKeyId)}</Field>
                    <Field label="Secret name">{s.name}</Field>
                    <Field label="Secret ARN">{s.arn}</Field>
                    <Field label="Secret description">{s.description || "-"}</Field>
                  </ColumnLayout>
                </Container>
                <SecretValueSection s={s} readOnly={isReplica} />
                <Container
                  header={
                    <Header variant="h2" description="A resource policy controls who else can use the secret." actions={<Button disabled={isReplica || deleted} onClick={() => setModal("policy")}>Edit permissions</Button>}>
                      Resource permissions - optional
                    </Header>
                  }
                >
                  {s.policy ? <CodeBlock label="Resource policy" code={pretty(s.policy)} /> : <Box color="text-body-secondary">No resource policy.</Box>}
                </Container>
              </SpaceBetween>
            ),
          },
          {
            id: "rotation",
            label: "Rotation",
            content: (
              <Container
                header={
                  <Header
                    variant="h2"
                    actions={
                      <SpaceBetween direction="horizontal" size="xs">
                        <Button disabled={!s.rotationEnabled || deleted || isReplica} onClick={() => setModal("rotate")}>
                          Rotate secret immediately
                        </Button>
                        <Button disabled={deleted || isReplica} onClick={() => setModal("rotation")}>
                          Edit rotation
                        </Button>
                      </SpaceBetween>
                    }
                  >
                    Rotation configuration
                  </Header>
                }
              >
                <ColumnLayout columns={3} variant="text-grid">
                  <Field label="Rotation status">
                    <StatusIndicator type={s.rotationEnabled ? "success" : "stopped"}>{s.rotationEnabled ? "Enabled" : "Disabled"}</StatusIndicator>
                  </Field>
                  <Field label="Rotation schedule">{s.rotationEnabled ? scheduleLabel(s.rotationRules) : "-"}</Field>
                  <Field label="Window duration">{s.rotationEnabled ? (s.rotationRules?.Duration ?? "-") : "-"}</Field>
                  <Field label="Last rotated date (UTC)">{s.lastRotated ? formatDate(s.lastRotated) : "-"}</Field>
                  <Field label="Next rotation date (UTC)">{s.rotationEnabled && s.nextRotation ? formatDate(s.nextRotation) : "-"}</Field>
                  <Field label="Lambda rotation function">{s.rotationLambdaArn ? s.rotationLambdaArn.split(":").pop() : "-"}</Field>
                </ColumnLayout>
              </Container>
            ),
          },
          {
            id: "versions",
            label: "Versions",
            content: (
              <Table
                header={<Header counter={`(${s.versions.length})`} description="Each value change makes a new version. Staging labels mark the current, previous and pending versions.">Secret versions</Header>}
                items={s.versions}
                columnDefinitions={[
                  { id: "id", header: "Version ID", cell: (v) => v.id },
                  { id: "stages", header: "Staging labels", cell: (v) => (v.stages.length ? v.stages.join(", ") : "-") },
                  { id: "accessed", header: "Last accessed (UTC)", cell: (v) => (v.lastAccessed ? formatDate(v.lastAccessed) : "-") },
                  { id: "created", header: "Created on (UTC)", cell: (v) => formatDate(v.createdAt) },
                ]}
              />
            ),
          },
          {
            id: "replication",
            label: "Replication",
            content: isReplica ? (
              <Container header={<Header variant="h2">Replicate secret</Header>}>
                <ColumnLayout columns={2} variant="text-grid">
                  <Field label="Primary Region">{regionName(s.primaryRegion!)}</Field>
                  <Field label="This Region">{regionName(region)}</Field>
                </ColumnLayout>
              </Container>
            ) : s.replicas.length ? (
              <Table
                header={
                  <Header
                    counter={`(${s.replicas.length})`}
                    actions={
                      <SpaceBetween direction="horizontal" size="xs">
                        <Button disabled={!replica} onClick={() => setModal("remove-replica")}>
                          Delete replica
                        </Button>
                        <Button disabled={deleted} onClick={() => setModal("replicate")}>
                          Add Region
                        </Button>
                      </SpaceBetween>
                    }
                  >
                    Replicate secret
                  </Header>
                }
                items={s.replicas}
                trackBy="region"
                selectionType="single"
                selectedItems={s.replicas.filter((r) => r.region === replica)}
                onSelectionChange={({ detail }) => setReplica(detail.selectedItems[0]?.region ?? null)}
                columnDefinitions={[
                  { id: "region", header: "Region", cell: (r) => `${regionName(r.region)} (${r.region})` },
                  { id: "status", header: "Replication status", cell: (r) => <StatusIndicator type={r.status === "InSync" ? "success" : r.status === "Failed" ? "error" : "in-progress"}>{r.status}</StatusIndicator> },
                  { id: "key", header: "Encryption key", cell: (r) => keyLabel(r.kmsKeyId) },
                  { id: "message", header: "Status message", cell: (r) => r.message ?? "-" },
                ]}
              />
            ) : (
              <Container header={<Header variant="h2" actions={<Button disabled={deleted} onClick={() => setModal("replicate")}>Replicate secret</Button>}>Replicate secret</Header>}>
                <Box color="text-body-secondary">This secret isn&apos;t replicated. Replicas are read-only copies in other Regions, kept in sync with this secret.</Box>
              </Container>
            ),
          },
          {
            id: "tags",
            label: "Tags",
            content: (
              <Table
                header={<Header counter={`(${s.tags.length})`} actions={<Button disabled={deleted || isReplica} onClick={() => setModal("tags")}>Edit tags</Button>}>Tags</Header>}
                items={s.tags}
                columnDefinitions={[
                  { id: "key", header: "Key", cell: (t) => t.key },
                  { id: "value", header: "Value", cell: (t) => t.value || "-" },
                ]}
                empty={<Box textAlign="center" color="inherit"><b>No tags</b></Box>}
              />
            ),
          },
        ]}
      />
      {modal === "description" && <DescriptionModal s={s} onDismiss={() => setModal(null)} done={ok} />}
      {modal === "key" && <KeyModal s={s} onDismiss={() => setModal(null)} done={ok} />}
      {modal === "delete" && <DeleteSecretModal name={name} onDismiss={() => setModal(null)} onDone={close} />}
      {modal === "restore" && (
        <ConfirmModal
          visible
          title="Cancel secret deletion"
          confirmLabel="Cancel deletion"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const r = await run(() => api(secretPath(name, "restore"), { method: "POST" }), `The deletion of ${name} was canceled.`);
            if (r.ok) await close();
          }}
        >
          <Box>The secret {name} will be available again, with the same value and settings.</Box>
        </ConfirmModal>
      )}
      {modal === "policy" && <PolicyModal s={s} onDismiss={() => setModal(null)} done={ok} />}
      {modal === "rotation" && <RotationModal s={s} onDismiss={() => setModal(null)} done={ok} />}
      {modal === "rotate" && (
        <ConfirmModal
          visible
          title="Rotate secret immediately"
          confirmLabel="Rotate"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const r = await run(() => api(secretPath(name, "rotation"), { method: "POST" }), `Rotation of ${name} started.`);
            if (r.ok) await close();
          }}
        >
          <Box>The rotation function creates a new version of the secret now. The schedule isn&apos;t changed.</Box>
        </ConfirmModal>
      )}
      {modal === "tags" && <TagsModal s={s} onDismiss={() => setModal(null)} done={ok} />}
      {modal === "replicate" && <ReplicateModal s={s} onDismiss={() => setModal(null)} done={ok} />}
      {modal === "remove-replica" && replica && (
        <ConfirmModal
          visible
          title="Delete replica"
          confirmLabel="Delete replica"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const r = await run(() => api(secretPath(name, "replicas", `&region=${replica}`), { method: "DELETE" }), `The replica in ${regionName(replica)} was deleted.`);
            if (r.ok) {
              setReplica(null);
              await close();
            }
          }}
        >
          <Box>The replica of {name} in {regionName(replica)} is deleted right away. The secret in this Region isn&apos;t changed.</Box>
        </ConfirmModal>
      )}
      {modal === "promote" && (
        <ConfirmModal
          visible
          title="Promote to standalone secret"
          confirmLabel="Promote replica"
          onDismiss={() => setModal(null)}
          onConfirm={async () => {
            const r = await run(() => api(secretPath(name, "promote"), { method: "POST" }), `${name} is now a standalone secret in ${regionName(region)}.`);
            if (r.ok) await close();
          }}
        >
          <Box>The replica stops syncing with the primary secret in {s.primaryRegion ? regionName(s.primaryRegion) : "its primary Region"} and becomes a separate secret that you can change here.</Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

type Done = (r: { ok: boolean; error?: ActionError }) => Promise<{ ok: boolean; error?: ActionError }> | { ok: boolean; error?: ActionError };

function SecretValueSection({ s, readOnly }: { s: SecretDetails; readOnly: boolean }) {
  const run = useAction();
  const [value, setValue] = useState<SecretValue | null>(null);
  const [editing, setEditing] = useState<ValueForm | null>(null);
  const [tab, setTab] = useState<"kv" | "plaintext">("kv");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const retrieve = async () => {
    setBusy(true);
    const r = await run(() => api<SecretValue>(secretPath(s.name, "value")));
    setBusy(false);
    if (r.ok) {
      setValue(r.value);
      setTab(r.value.string !== undefined && valueFormFrom(r.value.string).mode === "kv" ? "kv" : "plaintext");
    }
  };
  const shown = value?.string !== undefined ? valueFormFrom(value.string) : null;
  const problem = editing ? valueError(editing) : null;
  return (
    <Container
      header={
        <Header
          variant="h2"
          description="Retrieve and view the secret value."
          actions={
            editing ? (
              <SpaceBetween direction="horizontal" size="xs">
                <Button onClick={() => setEditing(null)}>Cancel</Button>
                <Button
                  variant="primary"
                  loading={busy}
                  disabled={!!problem}
                  onClick={async () => {
                    setBusy(true);
                    const r = await run(() => api(secretPath(s.name, "value"), { method: "PUT", body: JSON.stringify({ value: editing }) }), `The secret value of ${s.name} was saved as a new version.`, { inlineError: true });
                    setBusy(false);
                    if (r.ok) {
                      setEditing(null);
                      setValue(null);
                      await refreshSecrets(s.name);
                    } else setError(r.error);
                  }}
                >
                  Save
                </Button>
              </SpaceBetween>
            ) : value ? (
              <Button disabled={readOnly || !!s.deletedDate || value.binary !== undefined} onClick={() => setEditing(valueFormFrom(value.string ?? ""))}>
                Edit
              </Button>
            ) : (
              <Button disabled={!!s.deletedDate} loading={busy} onClick={retrieve}>
                Retrieve secret value
              </Button>
            )
          }
        >
          Secret value
        </Header>
      }
    >
      {editing ? (
        <SpaceBetween size="m">
          <ValueEditor value={editing} set={setEditing} />
          {problem && <Box color="text-status-error">{problem}</Box>}
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      ) : !value ? (
        <Box color="text-body-secondary">The value is hidden until you retrieve it. Retrieving it counts as access: it updates Last retrieved.</Box>
      ) : value.binary !== undefined ? (
        <SpaceBetween size="s">
          <Alert type="info">This secret is stored as binary, which only the AWS CLI and SDKs can store and edit. It&apos;s shown here as base64.</Alert>
          <CodeBlock label="Secret binary (base64)" code={value.binary} />
        </SpaceBetween>
      ) : (
        <Tabs
          activeTabId={tab}
          onChange={({ detail }) => setTab(detail.activeTabId as typeof tab)}
          tabs={[
            {
              id: "kv",
              label: "Key/value",
              disabled: shown?.mode !== "kv",
              content: (
                <Table
                  variant="embedded"
                  items={shown?.mode === "kv" ? shown.pairs : []}
                  columnDefinitions={[
                    { id: "key", header: "Secret key", cell: (p) => p.key },
                    { id: "value", header: "Secret value", cell: (p) => p.value },
                  ]}
                />
              ),
            },
            { id: "plaintext", label: "Plaintext", content: <Textarea value={value.string ?? ""} readOnly rows={6} ariaLabel="Secret value plaintext" /> },
          ]}
        />
      )}
    </Container>
  );
}

function DescriptionModal({ s, onDismiss, done }: { s: SecretDetails; onDismiss: () => void; done: Done }) {
  const [description, setDescription] = useState(s.description);
  return (
    <FormModal
      title="Edit description"
      submitLabel="Save"
      problem={description.length > 2048 ? "A description can have up to 2,048 characters." : null}
      onDismiss={onDismiss}
      onSubmit={async (run) => done(await run(() => api(secretPath(s.name), { method: "PATCH", body: JSON.stringify({ description }) }), `The description of ${s.name} was saved.`, { inlineError: true }))}
    >
      <FormField label="Description">
        <Textarea value={description} rows={3} onChange={({ detail }) => setDescription(detail.value)} />
      </FormField>
    </FormModal>
  );
}

function KeyModal({ s, onDismiss, done }: { s: SecretDetails; onDismiss: () => void; done: Done }) {
  const [key, setKey] = useState(!s.kmsKeyId || s.kmsKeyId === "DefaultEncryptionKey" ? DEFAULT_KEY : s.kmsKeyId);
  return (
    <FormModal
      title="Edit encryption key"
      submitLabel="Save"
      onDismiss={onDismiss}
      onSubmit={async (run) => done(await run(() => api(secretPath(s.name), { method: "PATCH", body: JSON.stringify({ kmsKeyId: key }) }), `The encryption key of ${s.name} was changed.`, { inlineError: true }))}
    >
      <KmsKeySelect value={key} onChange={setKey} />
      <Box variant="small">New versions of the secret are encrypted with this key. Existing versions keep the key they were encrypted with.</Box>
    </FormModal>
  );
}

function PolicyModal({ s, onDismiss, done }: { s: SecretDetails; onDismiss: () => void; done: Done }) {
  const [policy, setPolicy] = useState(pretty(s.policy));
  return (
    <FormModal
      title="Edit resource permissions"
      submitLabel="Save"
      size="large"
      problem={policyError(policy)}
      onDismiss={onDismiss}
      onSubmit={async (run) =>
        done(await run(() => api(secretPath(s.name, "policy"), { method: "PUT", body: JSON.stringify({ policy }) }), policy.trim() ? `The resource policy of ${s.name} was saved.` : `The resource policy of ${s.name} was deleted.`, { inlineError: true }))
      }
    >
      <CodeEditor ariaLabel="Resource policy" value={policy} onChange={setPolicy} rows={16} />
      <Box variant="small">Clear the policy to delete it. Policies that grant public access are refused (BlockPublicPolicy).</Box>
    </FormModal>
  );
}

function RotationModal({ s, onDismiss, done }: { s: SecretDetails; onDismiss: () => void; done: Done }) {
  const [r, setR] = useState(() => rotationFormFrom(s));
  return (
    <FormModal
      title="Edit rotation configuration"
      submitLabel="Save"
      size="large"
      problem={rotationError(r)}
      onDismiss={onDismiss}
      onSubmit={async (run) => done(await run(() => api(secretPath(s.name, "rotation"), { method: "PUT", body: JSON.stringify({ rotation: r }) }), r.enabled ? `Rotation of ${s.name} was configured.` : `Automatic rotation of ${s.name} was turned off.`, { inlineError: true }))}
    >
      <RotationFields r={r} set={setR} />
    </FormModal>
  );
}

function TagsModal({ s, onDismiss, done }: { s: SecretDetails; onDismiss: () => void; done: Done }) {
  const [tags, setTags] = useState(s.tags);
  return (
    <FormModal
      title="Edit tags"
      submitLabel="Save"
      size="large"
      problem={tagsError(tags)}
      onDismiss={onDismiss}
      onSubmit={async (run) => done(await run(() => api(secretPath(s.name, "tags"), { method: "PUT", body: JSON.stringify({ tags }) }), `The tags of ${s.name} were saved.`, { inlineError: true }))}
    >
      <S3TagsEditor tags={tags} onChange={setTags} max={50} />
    </FormModal>
  );
}

function ReplicateModal({ s, onDismiss, done }: { s: SecretDetails; onDismiss: () => void; done: Done }) {
  const { region } = useInstance();
  const [replicas, setReplicas] = useState<ReplicaInput[]>([{ region: "", kmsKeyId: "" }]);
  const existing = s.replicas.map((r) => r.region);
  const problem = !replicas.length ? "Choose at least one Region." : replicas.some((r) => existing.includes(r.region)) ? "The secret is already replicated to that Region." : replicasError(replicas, region);
  return (
    <FormModal
      title="Add replica regions"
      submitLabel="Replicate"
      size="large"
      problem={problem}
      onDismiss={onDismiss}
      onSubmit={async (run) => done(await run(() => api(secretPath(s.name, "replicas"), { method: "POST", body: JSON.stringify({ replicas }) }), `Replication of ${s.name} started.`, { inlineError: true }))}
    >
      <ReplicaEditor replicas={replicas} set={setReplicas} />
    </FormModal>
  );
}
