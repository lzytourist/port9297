"use client";

import { useState } from "react";
import Alert from "@cloudscape-design/components/alert";
import AttributeEditor from "@cloudscape-design/components/attribute-editor";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import FormField from "@cloudscape-design/components/form-field";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tabs from "@cloudscape-design/components/tabs";
import Textarea from "@cloudscape-design/components/textarea";
import Toggle from "@cloudscape-design/components/toggle";
import { invalidate, useApi, useInstance } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { REGIONS } from "@/lib/regions";
import {
  builtSchedule,
  DEFAULT_KEY,
  secretHref,
  valueFormFrom,
  valueString,
  waitingPeriodError,
  type ReplicaInput,
  type RotationForm,
  type RotationUnit,
  type SecretDetails,
  type ValueForm,
} from "@/lib/secrets";

// ---------- Data ----------

export const secretPath = (name: string, part?: string, query = "") => `/api/secrets/secret${part ? `/${part}` : ""}?name=${encodeURIComponent(name)}${query}`;

export function useSecret(name: string | null) {
  return useApi<SecretDetails>(name ? secretPath(name) : null);
}

/** Marks the secrets list and the secret's details as stale after a change. */
export async function refreshSecrets(name?: string) {
  await Promise.all([invalidate("/api/secrets"), name ? invalidate("/api/secrets/secret") : Promise.resolve()]);
}

export function secretCrumbs(name?: string, page?: { text: string; href: string }) {
  return [
    { text: "Secrets Manager", href: "/secretsmanager" },
    { text: "Secrets", href: "/secretsmanager" },
    ...(name ? [{ text: name, href: secretHref(name) }] : []),
    ...(page ? [page] : []),
  ];
}

/** A dialog with a form: Cancel, and a primary button that runs `onSubmit`. Errors show inside the dialog. */
export function FormModal(props: {
  title: string;
  submitLabel: string;
  problem?: string | null;
  size?: "medium" | "large";
  onDismiss: () => void;
  onSubmit: (run: ReturnType<typeof useAction>) => Promise<{ ok: boolean; error?: ActionError }>;
  children: React.ReactNode;
}) {
  const run = useAction();
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  return (
    <Modal
      visible
      size={props.size ?? "medium"}
      header={props.title}
      onDismiss={props.onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={props.onDismiss}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (props.problem) return;
                setBusy(true);
                const r = await props.onSubmit(run);
                setBusy(false);
                if (!r.ok && r.error) setError(r.error);
              }}
            >
              {props.submitLabel}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        {props.children}
        {touched && props.problem && <Alert type="error">{props.problem}</Alert>}
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}

// ---------- Fields ----------

/** "Key/value" and "Plaintext" tabs, as on Store a new secret and Edit secret value. */
export function ValueEditor({ value: v, set }: { value: ValueForm; set: (v: ValueForm) => void }) {
  const setPair = (i: number, patch: Partial<ValueForm["pairs"][number]>) => set({ ...v, pairs: v.pairs.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  return (
    <Tabs
      activeTabId={v.mode}
      onChange={({ detail }) => {
        const mode = detail.activeTabId as ValueForm["mode"];
        // Switching shows the same value the other way: pairs as JSON, or JSON as pairs.
        if (mode === "plaintext") set({ ...v, mode, text: v.pairs.some((p) => p.key) ? JSON.stringify(JSON.parse(valueString(v)), null, 2) : v.text });
        else {
          const parsed = valueFormFrom(v.text);
          set({ ...v, mode, pairs: parsed.mode === "kv" ? parsed.pairs : v.pairs });
        }
      }}
      tabs={[
        {
          id: "kv",
          label: "Key/value",
          content: (
            <AttributeEditor
              items={v.pairs}
              addButtonText="Add row"
              removeButtonText="Remove"
              onAddButtonClick={() => set({ ...v, pairs: [...v.pairs, { key: "", value: "" }] })}
              onRemoveButtonClick={({ detail }) => set({ ...v, pairs: v.pairs.filter((_, i) => i !== detail.itemIndex) })}
              empty="No key/value pairs."
              definition={[
                { label: "Key", control: (p, i) => <Input value={p.key} placeholder="Enter key" onChange={({ detail }) => setPair(i, { key: detail.value })} /> },
                { label: "Value", control: (p, i) => <Input value={p.value} placeholder="Enter value" onChange={({ detail }) => setPair(i, { value: detail.value })} /> },
              ]}
            />
          ),
        },
        {
          id: "plaintext",
          label: "Plaintext",
          content: <Textarea value={v.text} rows={8} ariaLabel="Plaintext" placeholder="Enter the secret value" onChange={({ detail }) => set({ ...v, text: detail.value })} />,
        },
      ]}
    />
  );
}

export function KmsKeySelect({ value, onChange, label = "Encryption key" }: { value: string; onChange: (v: string) => void; label?: string }) {
  const keys = useApi<{ keys: { id: string; arn: string; alias?: string }[] }>("/api/dynamodb/resources?type=kms");
  const options = [
    { value: DEFAULT_KEY, label: "aws/secretsmanager", description: "The AWS managed key for Secrets Manager" },
    ...(keys.data?.keys ?? []).map((k) => ({ value: k.arn, label: k.alias ?? k.id, description: k.arn })),
  ];
  return (
    <FormField label={label} description="The AWS KMS key that encrypts the secret value.">
      <Select
        ariaLabel={label}
        statusType={keys.isLoading ? "loading" : "finished"}
        selectedOption={options.find((o) => o.value === value || (value === "DefaultEncryptionKey" && o.value === DEFAULT_KEY)) ?? { value, label: value }}
        options={options}
        onChange={({ detail }) => onChange(detail.selectedOption.value!)}
      />
    </FormField>
  );
}

export function RotationFields({ r, set }: { r: RotationForm; set: (r: RotationForm) => void }) {
  const functions = useApi<{ functions: { name: string; arn: string }[] }>(r.enabled ? "/api/lambda/functions" : null);
  const options = (functions.data?.functions ?? []).map((f) => ({ value: f.arn, label: f.name, description: f.arn }));
  const units: { value: RotationUnit; label: string }[] = [
    { value: "hours", label: "Hours" },
    { value: "days", label: "Days" },
    { value: "weeks", label: "Weeks" },
    { value: "months", label: "Months" },
  ];
  return (
    <SpaceBetween size="l">
      <Toggle checked={r.enabled} onChange={({ detail }) => set({ ...r, enabled: detail.checked })}>
        Automatic rotation
      </Toggle>
      {r.enabled && (
        <SpaceBetween size="l">
          <FormField label="Rotation schedule" description="When Secrets Manager rotates the secret, in UTC.">
            <SpaceBetween size="s">
              <RadioGroup
                value={r.mode}
                onChange={({ detail }) => set({ ...r, mode: detail.value as RotationForm["mode"], expression: r.expression || builtSchedule(r) })}
                items={[
                  { value: "builder", label: "Schedule expression builder" },
                  { value: "expression", label: "Schedule expression" },
                ]}
              />
              {r.mode === "builder" ? (
                <ColumnLayout columns={2}>
                  <FormField label="Time unit">
                    <Select selectedOption={units.find((u) => u.value === r.unit)!} options={units} onChange={({ detail }) => set({ ...r, unit: detail.selectedOption.value as RotationUnit })} />
                  </FormField>
                  <FormField label={units.find((u) => u.value === r.unit)!.label} description={r.unit === "hours" ? "At least 4." : r.unit === "months" ? "On the 1st of the month." : undefined}>
                    <Input type="number" value={r.every} onChange={({ detail }) => set({ ...r, every: detail.value })} />
                  </FormField>
                </ColumnLayout>
              ) : (
                <Input value={r.expression} ariaLabel="Schedule expression" placeholder="rate(10 days) or cron(0 16 1,15 * ? *)" onChange={({ detail }) => set({ ...r, expression: detail.value })} />
              )}
            </SpaceBetween>
          </FormField>
          <FormField label="Window duration - optional" description="How long the rotation window stays open, in hours, such as 3h. By default it closes at the end of the period.">
            <Input value={r.window} placeholder="3h" onChange={({ detail }) => set({ ...r, window: detail.value })} />
          </FormField>
          <Checkbox checked={r.rotateImmediately} onChange={({ detail }) => set({ ...r, rotateImmediately: detail.checked })}>
            Rotate immediately when the secret is stored. The next rotation will begin on your schedule.
          </Checkbox>
          <FormField label="Rotation function" description="The Lambda function that rotates the secret. Saving also lets Secrets Manager invoke it.">
            <Select
              placeholder="Choose a rotation function"
              empty="No Lambda functions"
              filteringType="auto"
              statusType={functions.isLoading ? "loading" : "finished"}
              selectedOption={options.find((o) => o.value === r.functionArn) ?? (r.functionArn ? { value: r.functionArn, label: r.functionArn } : null)}
              options={options}
              onChange={({ detail }) => set({ ...r, functionArn: detail.selectedOption.value! })}
            />
          </FormField>
        </SpaceBetween>
      )}
    </SpaceBetween>
  );
}

export function ReplicaEditor({ replicas, set }: { replicas: ReplicaInput[]; set: (r: ReplicaInput[]) => void }) {
  const { region } = useInstance();
  const options = REGIONS.filter((r) => r.id !== region).map((r) => ({ value: r.id, label: r.name, description: r.id }));
  const setRow = (i: number, patch: Partial<ReplicaInput>) => set(replicas.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <AttributeEditor
      items={replicas}
      addButtonText="Add more regions"
      removeButtonText="Remove"
      onAddButtonClick={() => set([...replicas, { region: "", kmsKeyId: "" }])}
      onRemoveButtonClick={({ detail }) => set(replicas.filter((_, i) => i !== detail.itemIndex))}
      empty="The secret isn't replicated."
      definition={[
        {
          label: "AWS Region",
          control: (r, i) => (
            <Select
              placeholder="Choose a Region"
              filteringType="auto"
              selectedOption={options.find((o) => o.value === r.region) ?? null}
              options={options}
              onChange={({ detail }) => setRow(i, { region: detail.selectedOption.value! })}
            />
          ),
        },
        { label: "Encryption key - optional", control: (r, i) => <Input value={r.kmsKeyId} placeholder="aws/secretsmanager" onChange={({ detail }) => setRow(i, { kmsKeyId: detail.value })} /> },
      ]}
    />
  );
}

// ---------- Dialogs ----------

export function DeleteSecretModal({ name, onDismiss, onDone }: { name: string; onDismiss: () => void; onDone: () => void }) {
  const [days, setDays] = useState("30");
  return (
    <FormModal
      title="Disable secret and schedule deletion"
      submitLabel="Schedule deletion"
      problem={waitingPeriodError(days)}
      onDismiss={onDismiss}
      onSubmit={async (run) => {
        const r = await run(() => api<{ deletionDate: string }>(secretPath(name, undefined, `&days=${days}`), { method: "DELETE" }), (x) => `The secret ${name} is scheduled for deletion on ${new Date(x.deletionDate).toUTCString()}.`, {
          inlineError: true,
        });
        if (r.ok) {
          await refreshSecrets(name);
          onDone();
        }
        return r;
      }}
    >
      <Alert type="warning">
        The secret <b>{name}</b> is disabled now: applications can&apos;t retrieve its value. It&apos;s deleted for good after the waiting period, unless you cancel the deletion.
      </Alert>
      <FormField label="Waiting period" description="How many days before the secret is deleted." constraintText="Between 7 and 30 days.">
        <Input type="number" value={days} onChange={({ detail }) => setDays(detail.value)} />
      </FormField>
    </FormModal>
  );
}
