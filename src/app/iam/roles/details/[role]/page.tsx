"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Modal from "@cloudscape-design/components/modal";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Tabs from "@cloudscape-design/components/tabs";
import Textarea from "@cloudscape-design/components/textarea";
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { Field, LastAccessedTab, PermissionsTab, TagsTab } from "@/components/iam";
import { usePrincipalBreadcrumbs } from "@/components/iam-pages";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { roleHref } from "@/lib/iam";

interface Role {
  name: string;
  arn: string;
  description?: string;
  createdAt?: string;
  maxSessionDuration?: number;
  lastActivity?: string;
  permissionsBoundary?: string;
  trustPolicy: unknown;
  trustedEntities: string[];
}

const DURATIONS = [1, 2, 4, 6, 8, 12].map((h) => ({ value: String(h * 3600), label: `${h} hour${h === 1 ? "" : "s"}` }));

function hours(seconds?: number) {
  const h = (seconds ?? 3600) / 3600;
  return `${h} hour${h === 1 ? "" : "s"}`;
}

/** The Summary "Edit" dialog: description and maximum session duration. */
function EditRoleModal({ role, onDismiss, onDone }: { role: Role; onDismiss: () => void; onDone: () => void }) {
  const run = useAction();
  const [description, setDescription] = useState(role.description ?? "");
  const [duration, setDuration] = useState(String(role.maxSessionDuration ?? 3600));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const options = DURATIONS.some((d) => d.value === duration)
    ? DURATIONS
    : [...DURATIONS, { value: duration, label: hours(Number(duration)) }];
  return (
    <Modal
      visible
      header={`Edit ${role.name}`}
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={description.length > 1000}
              onClick={async () => {
                setBusy(true);
                const done = await run(
                  () =>
                    api(`/api/iam/roles/${role.name}`, {
                      method: "PATCH",
                      body: JSON.stringify({ description, maxSessionDuration: Number(duration) }),
                    }),
                  "Role updated.",
                  { inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  onDone();
                  onDismiss();
                } else setError(done.error);
              }}
            >
              Save changes
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="l">
        <FormField label="Description" constraintText="Maximum 1000 characters.">
          <Textarea value={description} rows={3} onChange={({ detail }) => setDescription(detail.value)} />
        </FormField>
        <FormField label="Maximum session duration" description="How long a session that assumes this role can last.">
          <Select
            selectedOption={options.find((o) => o.value === duration) ?? null}
            options={options}
            onChange={({ detail }) => setDuration(detail.selectedOption.value!)}
          />
        </FormField>
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}

export default function RolePage() {
  const { role } = useParams<{ role: string }>();
  usePrincipalBreadcrumbs("role", role);
  const router = useRouter();
  const run = useAction();
  const { data, error, isLoading, mutate } = useApi<Role>(`/api/iam/roles/${role}`);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (isLoading) return <StatusIndicator type="loading">Loading role</StatusIndicator>;
  if (error || !data) return <StatusIndicator type="error">{error?.message ?? "Role not found."}</StatusIndicator>;

  return (
    <SpaceBetween size="l">
      <Header variant="h1" actions={<Button onClick={() => setDeleting(true)}>Delete</Button>}>
        {role}
      </Header>
      <Container
        header={
          <Header variant="h2" actions={<Button onClick={() => setEditing(true)}>Edit</Button>}>
            Summary
          </Header>
        }
      >
        <ColumnLayout columns={3} variant="text-grid">
          <SpaceBetween size="l">
            <Field label="Creation date">{formatDate(data.createdAt)}</Field>
            <Field label="Last activity">{data.lastActivity ? formatDate(data.lastActivity) : "-"}</Field>
          </SpaceBetween>
          <SpaceBetween size="l">
            <Field label="ARN">
              <CopyToClipboard variant="inline" textToCopy={data.arn} copySuccessText="ARN copied" copyErrorText="Couldn't copy" />
            </Field>
            <Field label="Maximum session duration">{hours(data.maxSessionDuration)}</Field>
          </SpaceBetween>
          <Field label="Description">{data.description || "-"}</Field>
        </ColumnLayout>
      </Container>
      <Tabs
        tabs={[
          {
            id: "permissions",
            label: "Permissions",
            content: <PermissionsTab kind="role" name={role} boundary={data.permissionsBoundary} onChanged={() => mutate()} />,
          },
          {
            id: "trust",
            label: "Trust relationships",
            content: (
              <Container
                header={
                  <Header
                    variant="h2"
                    description="Entities that can assume this role under specified conditions."
                    actions={<Button onClick={() => router.push(`${roleHref(role)}/edit-trust-policy`)}>Edit trust policy</Button>}
                  >
                    Trusted entities
                  </Header>
                }
              >
                <CodeBlock label="Trust policy" code={JSON.stringify(data.trustPolicy, null, 4)} />
              </Container>
            ),
          },
          { id: "tags", label: "Tags", content: <TagsTab apiPath={`/api/iam/roles/${role}/tags`} resource="role" /> },
          { id: "last-accessed", label: "Last Accessed", content: <LastAccessedTab arn={data.arn} /> },
        ]}
      />
      {editing && <EditRoleModal role={data} onDismiss={() => setEditing(false)} onDone={() => mutate()} />}
      <ConfirmModal
        visible={deleting}
        title={`Delete ${role}?`}
        confirmLabel="Delete"
        confirmPhrase={role}
        warning="Deleting a role also removes its attached policies and inline policies. Anything that uses the role loses its permissions."
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          const done = await run(() => api(`/api/iam/roles/${role}`, { method: "DELETE" }), `Role ${role} deleted.`, {
            successPath: "/iam/roles",
          });
          setDeleting(false);
          if (done.ok) {
            await invalidate("/api/iam/roles");
            router.push("/iam/roles");
          }
        }}
      />
    </SpaceBetween>
  );
}
