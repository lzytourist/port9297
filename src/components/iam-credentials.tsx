"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Modal from "@cloudscape-design/components/modal";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import ConfirmModal from "@/components/ConfirmModal";
import { Field } from "@/components/iam";
import { PasswordFields, RetrievePassword, type PasswordChoice } from "@/components/iam-user";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { generatePassword, passwordError, userHref, type TagPair } from "@/lib/iam";

export interface AccessKey {
  id: string;
  status: string;
  createdAt?: string;
  lastUsed?: string;
  description?: string;
}

export interface User {
  name: string;
  arn: string;
  path?: string;
  createdAt?: string;
  passwordLastUsed?: string;
  permissionsBoundary?: string;
  consoleAccess: { createdAt?: string; passwordResetRequired: boolean } | null;
  accessKeys: AccessKey[];
  groups: string[];
  tags: TagPair[];
}

/** "Enable console access" / "Manage console access". */
function ConsoleAccessModal({ user, onDismiss, onDone }: { user: User; onDismiss: () => void; onDone: () => void }) {
  const run = useAction();
  const enabled = !!user.consoleAccess;
  const [access, setAccess] = useState<"enable" | "disable">("enable");
  const [password, setPassword] = useState<PasswordChoice>({
    mode: enabled ? "keep" : "auto",
    custom: "",
    resetRequired: user.consoleAccess?.passwordResetRequired ?? true,
  });
  const generated = useMemo(() => generatePassword(), []);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const problem = access === "enable" && password.mode === "custom" ? passwordError(password.custom, user.name) : null;

  async function apply() {
    setTouched(true);
    if (problem) return;
    // Keeping the password while console access stays on changes nothing.
    if (access === "enable" && password.mode === "keep") {
      onDismiss();
      return;
    }
    const pw = password.mode === "custom" ? password.custom : generated;
    setBusy(true);
    const done = await run(
      () =>
        api(`/api/iam/users/${user.name}/console-access`, {
          method: "PUT",
          body: JSON.stringify(
            access === "disable"
              ? { enabled: false }
              : { enabled: true, password: pw, passwordResetRequired: password.resetRequired },
          ),
        }),
      access === "disable" ? "Console access disabled." : enabled ? "Console password updated." : "Console access enabled.",
      { inlineError: true },
    );
    setBusy(false);
    if (!done.ok) {
      setError(done.error);
      return;
    }
    onDone();
    if (access === "enable") setShown(pw);
    else onDismiss();
  }

  if (shown) {
    return (
      <Modal
        visible
        size="large"
        header="Console password"
        onDismiss={onDismiss}
        footer={
          <Box float="right">
            <Button variant="primary" onClick={onDismiss}>
              Close
            </Button>
          </Box>
        }
      >
        <RetrievePassword user={user.name} password={shown} />
      </Modal>
    );
  }

  return (
    <Modal
      visible
      size="medium"
      header={enabled ? "Manage console access" : "Enable console access"}
      onDismiss={onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={onDismiss}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={apply}>
              {enabled ? "Apply" : "Enable console access"}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="l">
        {enabled && (
          <FormField label="Console access">
            <RadioGroup
              value={access}
              onChange={({ detail }) => setAccess(detail.value as "enable" | "disable")}
              items={[
                { value: "enable", label: "Enable" },
                { value: "disable", label: "Disable", description: "The user can no longer sign in to the console." },
              ]}
            />
          </FormField>
        )}
        {access === "enable" && (
          <PasswordFields value={password} onChange={setPassword} user={user.name} allowKeep={enabled} touched={touched} />
        )}
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}

/** One "Access key N" container with its Actions menu. */
function AccessKeyContainer(props: { user: string; index: number; accessKey: AccessKey; onChanged: () => void }) {
  const run = useAction();
  const k = props.accessKey;
  const [deleting, setDeleting] = useState(false);
  const active = k.status === "Active";

  async function setStatus(status: "Active" | "Inactive") {
    await run(
      () => api(`/api/iam/users/${props.user}/access-keys/${k.id}`, { method: "PATCH", body: JSON.stringify({ status }) }),
      `Access key ${k.id} ${status === "Active" ? "activated" : "deactivated"}.`,
    );
    props.onChanged();
  }

  return (
    <Container
      header={
        <Header
          variant="h3"
          description={k.description}
          actions={
            <ButtonDropdown
              items={[
                active ? { id: "deactivate", text: "Deactivate" } : { id: "activate", text: "Activate" },
                { id: "delete", text: "Delete" },
              ]}
              onItemClick={({ detail }) => {
                if (detail.id === "delete") setDeleting(true);
                else void setStatus(detail.id === "activate" ? "Active" : "Inactive");
              }}
            >
              Actions
            </ButtonDropdown>
          }
        >
          Access key {props.index + 1}
        </Header>
      }
    >
      <ColumnLayout columns={4} variant="text-grid">
        <Field label="Access key ID">{k.id}</Field>
        <Field label="Status">
          {active ? <StatusIndicator>Active</StatusIndicator> : <StatusIndicator type="stopped">Inactive</StatusIndicator>}
        </Field>
        <Field label="Created">{formatDate(k.createdAt)}</Field>
        <Field label="Last used">{k.lastUsed ? formatDate(k.lastUsed) : "Never"}</Field>
      </ColumnLayout>
      <ConfirmModal
        visible={deleting}
        title={`Delete ${k.id}?`}
        confirmLabel="Delete"
        confirmPhrase={active ? undefined : k.id}
        confirmDisabled={active}
        warning={
          active
            ? "Before you can delete an access key, you must deactivate it. Applications that use this key will stop working."
            : "Applications that use this key will stop working. This can't be undone."
        }
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          await run(() => api(`/api/iam/users/${props.user}/access-keys/${k.id}`, { method: "DELETE" }), `Access key ${k.id} deleted.`);
          setDeleting(false);
          props.onChanged();
        }}
      >
        {active ? (
          <Button
            onClick={async () => {
              await setStatus("Inactive");
            }}
          >
            Deactivate
          </Button>
        ) : null}
      </ConfirmModal>
    </Container>
  );
}

/** The Security credentials tab: console sign-in and access keys. */
export function SecurityCredentials({ user, onChanged }: { user: User; onChanged: () => void }) {
  const router = useRouter();
  const [managing, setManaging] = useState(false);
  const access = user.consoleAccess;
  return (
    <SpaceBetween size="l">
      <Container
        header={
          <Header
            variant="h2"
            actions={
              <Button onClick={() => setManaging(true)}>{access ? "Manage console access" : "Enable console access"}</Button>
            }
          >
            Console sign-in
          </Header>
        }
      >
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Console sign-in link">
            <Box color="text-body-secondary">AWS Emulator has no sign-in page</Box>
          </Field>
          <Field label="Console password">
            {access ? `Set ${formatDate(access.createdAt)}` : "Not enabled"}
          </Field>
          <Field label="Last console sign-in">{user.passwordLastUsed ? formatDate(user.passwordLastUsed) : "Never"}</Field>
        </ColumnLayout>
      </Container>
      <Container
        header={
          <Header
            variant="h2"
            counter={`(${user.accessKeys.length})`}
            description="Use access keys to send programmatic calls to AWS from the AWS CLI, AWS Tools for PowerShell, AWS SDKs or direct AWS API calls. You can have a maximum of two access keys (active or inactive) at a time."
            actions={
              <Button
                disabled={user.accessKeys.length >= 2}
                onClick={() => router.push(`${userHref(user.name)}/create-access-key`)}
              >
                Create access key
              </Button>
            }
          >
            Access keys
          </Header>
        }
      >
        {user.accessKeys.length === 0 ? (
          <Box textAlign="center" color="text-body-secondary">
            No access keys. As a best practice, avoid using long-term credentials like access keys.
          </Box>
        ) : (
          <SpaceBetween size="m">
            {user.accessKeys.map((k, i) => (
              <AccessKeyContainer key={k.id} user={user.name} index={i} accessKey={k} onChanged={onChanged} />
            ))}
          </SpaceBetween>
        )}
      </Container>
      {managing && <ConsoleAccessModal user={user} onDismiss={() => setManaging(false)} onDone={onChanged} />}
    </SpaceBetween>
  );
}

export const ACCESS_KEY_USE_CASES = [
  { value: "cli", label: "Command Line Interface (CLI)", description: "You plan to use this access key to enable the AWS CLI to access your AWS account." },
  { value: "local", label: "Local code", description: "You plan to use this access key to enable application code in a local development environment to access your AWS account." },
  { value: "compute", label: "Application running on an AWS compute service", description: "You plan to use this access key to enable application code running on an AWS compute service like Amazon EC2 to access your AWS account." },
  { value: "third-party", label: "Third-party service", description: "You plan to use this access key to enable access for a third-party application or service that monitors or manages your AWS resources." },
  { value: "outside", label: "Application running outside AWS", description: "You plan to use this access key to authenticate workloads running in your data center or other infrastructure outside of AWS." },
  { value: "other", label: "Other", description: "Your use case is not listed here." },
];
