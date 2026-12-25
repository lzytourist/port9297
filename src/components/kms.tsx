"use client";

import { useState } from "react";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Alert from "@cloudscape-design/components/alert";
import AttributeEditor from "@cloudscape-design/components/attribute-editor";
import Box from "@cloudscape-design/components/box";
import Checkbox from "@cloudscape-design/components/checkbox";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Pagination from "@cloudscape-design/components/pagination";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import TextFilter from "@cloudscape-design/components/text-filter";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { useAction } from "@/components/PageChrome";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { keyName, stateStatus, waitingPeriodError, type KeySummary } from "@/lib/kms";

// ---------- Data ----------

export const keyPath = (id: string, part?: string, query = "") => `/api/kms/key${part ? `/${part}` : ""}?id=${encodeURIComponent(id)}${query}`;

/** Marks the key lists and key pages as stale after a change. */
export async function refreshKeys() {
  await Promise.all([invalidate("/api/kms/keys"), invalidate("/api/kms/key")]);
}

export function kmsCrumbs(page?: { text: string; href: string }, list: "customer" | "aws" = "customer") {
  return [
    { text: "Key Management Service", href: "/kms" },
    list === "aws" ? { text: "AWS managed keys", href: "/kms/aws-keys" } : { text: "Customer managed keys", href: "/kms/keys" },
    ...(page ? [page] : []),
  ];
}

export function KeyState({ state }: { state: string }) {
  const s = stateStatus(state);
  return <StatusIndicator type={s.type}>{s.label}</StatusIndicator>;
}

/** Downloads bytes as a file. */
export function download(name: string, data: BlobPart, type = "application/octet-stream") {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

// ---------- Key administrators and key users ----------

interface Principal {
  name: string;
  arn: string;
  path: string;
  type: "User" | "Role";
}

/** The IAM users and roles in the account, to choose key administrators or key users from. */
export function PrincipalTable({ title, description, selected, onChange }: { title: string; description: string; selected: string[]; onChange: (arns: string[]) => void }) {
  const users = useApi<{ users: { name: string; arn: string; path?: string }[] }>("/api/iam/users");
  const roles = useApi<{ roles: { name: string; arn: string; path?: string }[] }>("/api/iam/roles");
  const all: Principal[] = [
    ...(users.data?.users ?? []).map((u) => ({ name: u.name, arn: u.arn, path: u.path ?? "/", type: "User" as const })),
    ...(roles.data?.roles ?? []).map((r) => ({ name: r.name, arn: r.arn, path: r.path ?? "/", type: "Role" as const })),
  ];
  const { items, collectionProps, filterProps, paginationProps, filteredItemsCount } = useCollection(all, {
    filtering: {
      empty: <Box textAlign="center" color="inherit">No IAM users or roles</Box>,
      noMatch: <Box textAlign="center" color="inherit">No matches</Box>,
    },
    pagination: { pageSize: 10 },
    sorting: { defaultState: { sortingColumn: { sortingField: "name" } } },
  });
  // Principals no longer in IAM stay chosen until removed.
  const missing = selected.filter((arn) => !all.some((p) => p.arn === arn));
  return (
    <SpaceBetween size="s">
      <Table
        {...collectionProps}
        header={<Header counter={`(${selected.length}/${all.length})`} description={description}>{title}</Header>}
        loading={users.isLoading || roles.isLoading}
        loadingText="Loading users and roles"
        selectionType="multi"
        trackBy="arn"
        selectedItems={all.filter((p) => selected.includes(p.arn))}
        onSelectionChange={({ detail }) => onChange([...missing, ...detail.selectedItems.map((p) => p.arn)])}
        ariaLabels={{ itemSelectionLabel: (_, p) => p.name, allItemsSelectionLabel: () => "Select all", selectionGroupLabel: "Users and roles" }}
        items={items}
        filter={<TextFilter {...filterProps} filteringPlaceholder="Search users and roles" countText={`${filteredItemsCount} matches`} />}
        pagination={<Pagination {...paginationProps} />}
        columnDefinitions={[
          { id: "name", header: "Name", sortingField: "name", cell: (p) => p.name },
          { id: "path", header: "Path", sortingField: "path", cell: (p) => p.path },
          { id: "type", header: "Type", sortingField: "type", cell: (p) => p.type },
        ]}
      />
      {missing.length > 0 && <Box variant="small">Also chosen, not found in IAM: {missing.join(", ")}</Box>}
    </SpaceBetween>
  );
}

/** Other AWS accounts that can use the key (as account IDs). */
export function AccountsEditor({ accounts, onChange }: { accounts: string[]; onChange: (a: string[]) => void }) {
  return (
    <AttributeEditor
      items={accounts}
      addButtonText="Add another AWS account"
      removeButtonText="Remove"
      onAddButtonClick={() => onChange([...accounts, ""])}
      onRemoveButtonClick={({ detail }) => onChange(accounts.filter((_, i) => i !== detail.itemIndex))}
      empty="No other AWS accounts."
      definition={[
        {
          label: "AWS account ID",
          control: (a, i) => (
            <Input value={a} placeholder="111122223333" inputMode="numeric" onChange={({ detail }) => onChange(accounts.map((x, j) => (j === i ? detail.value.trim() : x)))} />
          ),
        },
      ]}
    />
  );
}

// ---------- Key actions ----------

export type KeyAction = "enable" | "disable" | "schedule-deletion" | "cancel-deletion" | "delete-material";

function KeysList({ keys }: { keys: readonly KeySummary[] }) {
  return (
    <Table
      variant="embedded"
      items={keys}
      columnDefinitions={[
        { id: "alias", header: "Aliases", cell: (k) => (k.aliases.length ? k.aliases.map((a) => a.replace(/^alias\//, "")).join(", ") : "-") },
        { id: "id", header: "Key ID", cell: (k) => k.id },
        { id: "state", header: "Status", cell: (k) => <KeyState state={k.state} /> },
      ]}
    />
  );
}

const names = (keys: readonly KeySummary[]) => (keys.length === 1 ? keyName(keys[0]) : `${keys.length} keys`);

/** The dialogs of the Key actions menu. Each acts on every key chosen. */
export function KeyActionModal({ action, keys, onDismiss, onDone }: { action: KeyAction; keys: readonly KeySummary[]; onDismiss: () => void; onDone: () => void }) {
  const [confirmed, setConfirmed] = useState(false);
  const [days, setDays] = useState("30");
  const forEach = (call: (k: KeySummary) => Promise<unknown>) => async () => {
    for (const k of keys) await call(k);
  };
  const submit = async (run: ReturnType<typeof useAction>, call: (k: KeySummary) => Promise<unknown>, message: string) => {
    const r = await run(forEach(call), message, { inlineError: true });
    await refreshKeys();
    if (r.ok) onDone();
    return r;
  };
  if (action === "enable")
    return (
      <FormModal title={keys.length === 1 ? "Enable key" : "Enable keys"} submitLabel="Enable key" onDismiss={onDismiss} onSubmit={(run) => submit(run, (k) => api(keyPath(k.id), { method: "PATCH", body: JSON.stringify({ enabled: true }) }), `Enabled ${names(keys)}.`)}>
        <Box>The key can be used in cryptographic operations again.</Box>
        <KeysList keys={keys} />
      </FormModal>
    );
  if (action === "disable")
    return (
      <FormModal
        title={keys.length === 1 ? "Disable key" : "Disable keys"}
        submitLabel="Disable key"
        problem={confirmed ? null : "Confirm that you want to disable the key."}
        onDismiss={onDismiss}
        onSubmit={(run) => submit(run, (k) => api(keyPath(k.id), { method: "PATCH", body: JSON.stringify({ enabled: false }) }), `Disabled ${names(keys)}.`)}
      >
        <Alert type="warning">A disabled key can&apos;t be used in cryptographic operations, so data encrypted under it can&apos;t be decrypted until you enable it again.</Alert>
        <KeysList keys={keys} />
        <Checkbox checked={confirmed} onChange={({ detail }) => setConfirmed(detail.checked)}>
          Confirm that you want to disable {keys.length === 1 ? "this key" : "these keys"}.
        </Checkbox>
      </FormModal>
    );
  if (action === "schedule-deletion")
    return (
      <FormModal
        title="Schedule key deletion"
        submitLabel="Schedule deletion"
        size="large"
        problem={waitingPeriodError(days) ?? (confirmed ? null : "Confirm that you want to schedule the deletion.")}
        onDismiss={onDismiss}
        onSubmit={(run) => submit(run, (k) => api(keyPath(k.id, undefined, `&days=${days}`), { method: "DELETE" }), `Scheduled ${names(keys)} for deletion in ${days} days.`)}
      >
        <Alert type="warning">
          Deleting a key deletes its key material. Data encrypted under it can never be decrypted again. During the waiting period the key can&apos;t be used, and you can cancel the deletion.
        </Alert>
        <FormField label="Waiting period (in days)" constraintText="Between 7 and 30 days.">
          <Input type="number" value={days} onChange={({ detail }) => setDays(detail.value)} />
        </FormField>
        <KeysList keys={keys} />
        <Checkbox checked={confirmed} onChange={({ detail }) => setConfirmed(detail.checked)}>
          Confirm that you want to schedule {keys.length === 1 ? "this key" : "these keys"} for deletion after a {days || "?"} day waiting period.
        </Checkbox>
      </FormModal>
    );
  if (action === "cancel-deletion")
    return (
      <FormModal title="Cancel key deletion" submitLabel="Cancel key deletion" onDismiss={onDismiss} onSubmit={(run) => submit(run, (k) => api(keyPath(k.id, "cancel-deletion"), { method: "POST" }), `Canceled the deletion of ${names(keys)}. The key is disabled: enable it to use it again.`)}>
        <Box>The key isn&apos;t deleted, and returns as disabled.</Box>
        <KeysList keys={keys} />
      </FormModal>
    );
  return (
    <FormModal
      title="Delete key material"
      submitLabel="Delete key material"
      problem={confirmed ? null : "Confirm that you want to delete the key material."}
      onDismiss={onDismiss}
      onSubmit={(run) => submit(run, (k) => api(keyPath(k.id, "import"), { method: "DELETE" }), `Deleted the key material of ${names(keys)}.`)}
    >
      <Alert type="warning">The key becomes unusable (Pending import) until you import the same key material again.</Alert>
      <KeysList keys={keys} />
      <Checkbox checked={confirmed} onChange={({ detail }) => setConfirmed(detail.checked)}>
        Confirm that you want to delete the key material.
      </Checkbox>
    </FormModal>
  );
}

/** Which Key actions apply to the chosen keys. */
export function keyActionItems(keys: readonly KeySummary[]) {
  const none = keys.length === 0;
  const all = (f: (k: KeySummary) => boolean) => !none && keys.every(f);
  return [
    { id: "enable", text: "Enable", disabled: !all((k) => k.state === "Disabled") },
    { id: "disable", text: "Disable", disabled: !all((k) => k.state === "Enabled") },
    { id: "schedule-deletion", text: "Schedule key deletion", disabled: !all((k) => k.state !== "PendingDeletion" && k.state !== "PendingReplicaDeletion") },
    { id: "cancel-deletion", text: "Cancel key deletion", disabled: !all((k) => k.state === "PendingDeletion") },
    { id: "delete-material", text: "Delete key material", disabled: !all((k) => k.origin === "EXTERNAL" && k.state !== "PendingImport" && k.state !== "PendingDeletion") },
  ];
}
