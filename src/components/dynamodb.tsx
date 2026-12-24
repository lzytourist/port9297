"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import TokenGroup from "@cloudscape-design/components/token-group";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import {
  autoScalingError,
  capacityError,
  defaultIndexName,
  ENCRYPTION_TYPES,
  indexNameError,
  KEY_TYPES,
  PROJECTIONS,
  attributeNameError,
  type BillingMode,
  type EncryptionType,
  type KeyAttribute,
  type KeyType,
  type Projection,
  type TableSettings,
  type TableSummary,
} from "@/lib/dynamodb";

// ---------- Data ----------

/** The table's description; with `refreshMs`, re-read on that interval (while it is changing). */
export const useTable = (name: string | null, refreshMs?: number) =>
  useApi<TableSummary>(name ? `/api/dynamodb/tables/${name}` : null, refreshMs ? { refreshInterval: refreshMs } : undefined);
export const useTableSettings = (name: string | null) => useApi<TableSettings>(name ? `/api/dynamodb/tables/${name}/settings` : null);

/** Marks everything the table pages show as stale, after a change. */
export async function refreshTable(name: string) {
  await Promise.all([
    invalidate(`/api/dynamodb/tables/${name}`),
    invalidate(`/api/dynamodb/tables/${name}/settings`),
    invalidate("/api/dynamodb/tables"),
    invalidate("/api/dynamodb/backups"),
  ]);
}

export const tableHref = (name: string, tab?: string) => `/dynamodb/tables/${name}${tab ? `?tab=${tab}` : ""}`;

export function tableCrumbs(name: string, page?: { text: string; href: string }) {
  return [
    { text: "DynamoDB", href: "/dynamodb" },
    { text: "Tables", href: "/dynamodb" },
    { text: name, href: tableHref(name) },
    ...(page ? [page] : []),
  ];
}

// ---------- Small display pieces ----------

export function keyLabel(key?: KeyAttribute): string {
  return key ? `${key.name} (${KEY_TYPES.find((t) => t.value === key.type)?.label ?? key.type})` : "-";
}

const STATUS_TEXT: Record<string, string> = { ACTIVE: "Active", CREATING: "Creating", UPDATING: "Updating", DELETING: "Deleting" };

export function TableStatus({ status }: { status?: string }) {
  const text = STATUS_TEXT[status ?? ""] ?? status ?? "Unknown";
  if (status === "ACTIVE") return <StatusIndicator type="success">{text}</StatusIndicator>;
  if (status === "CREATING" || status === "UPDATING") return <StatusIndicator type="in-progress">{text}</StatusIndicator>;
  if (status === "DELETING") return <StatusIndicator type="pending">{text}</StatusIndicator>;
  return <StatusIndicator type="info">{text}</StatusIndicator>;
}

/** On/Off and the other ENABLED-style statuses, as the console shows them. */
export function OnOff({ status }: { status?: string }) {
  if (status === "ENABLED" || status === "ACTIVE") return <StatusIndicator type="success">On</StatusIndicator>;
  if (status === "ENABLING") return <StatusIndicator type="in-progress">Turning on</StatusIndicator>;
  if (status === "DISABLING") return <StatusIndicator type="in-progress">Turning off</StatusIndicator>;
  return <StatusIndicator type="stopped">Off</StatusIndicator>;
}

// ---------- Edit pages ----------

interface Loaded {
  table: TableSummary;
  settings: TableSettings;
}

/**
 * A table's edit page: loads the table and its settings, shows a form, saves one setting with
 * PUT .../settings (or `submit`) and returns to the tab it was opened from.
 */
export function TableEditPage<T>(props: {
  title: string;
  description?: string;
  setting?: string;
  submit?: (name: string, value: T, loaded: Loaded) => Promise<unknown>;
  /** The tab to go back to. */
  tab: string;
  initial: (loaded: Loaded) => T;
  render: (value: T, setValue: (v: T) => void, loaded: Loaded) => React.ReactNode;
  value?: (v: T, loaded: Loaded) => unknown;
  error?: (v: T, loaded: Loaded) => string | null;
  success: string;
  saveLabel?: string;
}) {
  const { table: name } = useParams<{ table: string }>();
  const { data: table, error } = useTable(name);
  const { data: settings } = useTableSettings(name);
  useBreadcrumbs(tableCrumbs(name, { text: props.title, href: "#" }));
  if (!table || !settings) return <StatusIndicator type={error ? "error" : "loading"}>{error?.message ?? "Loading table"}</StatusIndicator>;
  return <EditForm {...props} name={name} loaded={{ table, settings }} />;
}

function EditForm<T>(props: Parameters<typeof TableEditPage<T>>[0] & { name: string; loaded: Loaded }) {
  const router = useRouter();
  const run = useAction();
  const [value, setValue] = useState<T>(() => props.initial(props.loaded));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const back = tableHref(props.name, props.tab);
  const problem = props.error?.(value, props.loaded) ?? null;
  return (
    <ContentLayout header={<Header variant="h1" description={props.description}>{props.title}</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(back)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const done = await run(
                  () =>
                    props.submit
                      ? props.submit(props.name, value, props.loaded)
                      : api(`/api/dynamodb/tables/${props.name}/settings`, {
                          method: "PUT",
                          body: JSON.stringify({ setting: props.setting, value: props.value ? props.value(value, props.loaded) : value }),
                        }),
                  props.success,
                  { successPath: back.split("?")[0], inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  await refreshTable(props.name);
                  router.push(back);
                } else setError(done.error);
              }}
            >
              {props.saveLabel ?? "Save changes"}
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          {props.render(value, setValue, props.loaded)}
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}

// ---------- Key attributes ----------

/** A key attribute: its name and, beside it, String, Number or Binary. */
export function KeyInput(props: {
  label: string;
  description?: string;
  optional?: boolean;
  value: KeyAttribute;
  onChange: (k: KeyAttribute) => void;
  errorText?: string | null;
  placeholder?: string;
}) {
  return (
    <FormField
      label={props.optional ? <>{props.label} - <i>optional</i></> : props.label}
      description={props.description}
      constraintText="1 to 255 characters and case sensitive."
      errorText={props.errorText}
    >
      <Grid gridDefinition={[{ colspan: 8 }, { colspan: 4 }]}>
        <Input value={props.value.name} placeholder={props.placeholder ?? "Enter the attribute name"} ariaLabel={`${props.label} name`} onChange={({ detail }) => props.onChange({ ...props.value, name: detail.value })} />
        <Select
          ariaLabel={`${props.label} type`}
          selectedOption={KEY_TYPES.find((t) => t.value === props.value.type)!}
          options={KEY_TYPES}
          onChange={({ detail }) => props.onChange({ ...props.value, type: detail.selectedOption.value as KeyType })}
        />
      </Grid>
    </FormField>
  );
}

export const keyError = (k: KeyAttribute, label: string, optional = false) => (optional && !k.name ? null : k.name ? attributeNameError(k.name) && `${label}: ${attributeNameError(k.name)}` : `Enter the ${label.toLowerCase()} name.`);

// ---------- Capacity ----------

export interface DimensionForm {
  autoScaling: boolean;
  units: string;
  min: string;
  max: string;
  target: string;
}

export interface CapacityForm {
  mode: BillingMode;
  read: DimensionForm;
  write: DimensionForm;
}

export const defaultDimension = (units = 5): DimensionForm => ({ autoScaling: true, units: String(units), min: "1", max: "10", target: "70" });

/** The form's value as the API wants it: `{ units }` or `{ autoScaling: { min, max, target } }`. */
export function dimensionValue(d: DimensionForm) {
  return d.autoScaling ? { units: Number(d.min), autoScaling: { min: Number(d.min), max: Number(d.max), target: Number(d.target) } } : { units: Number(d.units), autoScaling: null };
}

export function capacityFormError(c: CapacityForm): string | null {
  if (c.mode !== "PROVISIONED") return null;
  for (const [label, d] of [
    ["Read capacity", c.read],
    ["Write capacity", c.write],
  ] as const) {
    const v = dimensionValue(d);
    const e = v.autoScaling ? autoScalingError(v.autoScaling, label) : capacityError(v.units, `${label} units`);
    if (e) return e;
  }
  return null;
}

function DimensionFields({ label, value, onChange }: { label: string; value: DimensionForm; onChange: (d: DimensionForm) => void }) {
  return (
    <SpaceBetween size="m">
      <Box variant="h3">{label}</Box>
      <FormField label="Auto scaling" description="Dynamically adjusts provisioned throughput capacity on your behalf in response to actual traffic patterns.">
        <RadioGroup
          value={value.autoScaling ? "on" : "off"}
          onChange={({ detail }) => onChange({ ...value, autoScaling: detail.value === "on" })}
          items={[
            { value: "on", label: "On" },
            { value: "off", label: "Off" },
          ]}
        />
      </FormField>
      {value.autoScaling ? (
        <ColumnLayout columns={3}>
          <FormField label="Minimum capacity units">
            <Input type="number" ariaLabel={`${label} minimum capacity units`} value={value.min} onChange={({ detail }) => onChange({ ...value, min: detail.value })} />
          </FormField>
          <FormField label="Maximum capacity units">
            <Input type="number" ariaLabel={`${label} maximum capacity units`} value={value.max} onChange={({ detail }) => onChange({ ...value, max: detail.value })} />
          </FormField>
          <FormField label="Target utilization (%)">
            <Input type="number" ariaLabel={`${label} target utilization`} value={value.target} onChange={({ detail }) => onChange({ ...value, target: detail.value })} />
          </FormField>
        </ColumnLayout>
      ) : (
        <FormField label="Provisioned capacity units">
          <Input type="number" ariaLabel={`${label} provisioned capacity units`} value={value.units} onChange={({ detail }) => onChange({ ...value, units: detail.value })} />
        </FormField>
      )}
    </SpaceBetween>
  );
}

export function CapacityFields({ value, onChange, children }: { value: CapacityForm; onChange: (c: CapacityForm) => void; children?: React.ReactNode }) {
  return (
    <SpaceBetween size="l">
      <FormField label="Capacity mode">
        <RadioGroup
          value={value.mode}
          onChange={({ detail }) => onChange({ ...value, mode: detail.value as BillingMode })}
          items={[
            { value: "PAY_PER_REQUEST", label: "On-demand", description: "Simplify billing by paying for the actual reads and writes your application performs." },
            { value: "PROVISIONED", label: "Provisioned", description: "Manage and optimize your costs by allocating read/write capacity in advance." },
          ]}
        />
      </FormField>
      {value.mode === "PROVISIONED" && (
        <SpaceBetween size="l">
          <DimensionFields label="Read capacity" value={value.read} onChange={(read) => onChange({ ...value, read })} />
          <DimensionFields label="Write capacity" value={value.write} onChange={(write) => onChange({ ...value, write })} />
          {children}
        </SpaceBetween>
      )}
    </SpaceBetween>
  );
}

// ---------- Encryption ----------

export interface EncryptionForm {
  type: EncryptionType;
  keyArn: string;
}

interface KmsKey {
  id: string;
  arn: string;
  alias?: string;
  description?: string;
}

export function EncryptionFields({ value, onChange }: { value: EncryptionForm; onChange: (e: EncryptionForm) => void }) {
  const { data, isLoading } = useApi<{ keys: KmsKey[] }>(value.type === "CUSTOMER_MANAGED" ? "/api/dynamodb/resources?type=kms" : null);
  const keys = data?.keys ?? [];
  const chosen = keys.find((k) => k.arn === value.keyArn);
  return (
    <SpaceBetween size="l">
      <FormField label="Encryption key management">
        <RadioGroup value={value.type} onChange={({ detail }) => onChange({ ...value, type: detail.value as EncryptionType })} items={ENCRYPTION_TYPES} />
      </FormField>
      {value.type === "CUSTOMER_MANAGED" && (
        <FormField label="AWS KMS key" description="Choose a key, or enter a key ARN. Customer managed keys are created in AWS KMS.">
          <SpaceBetween size="xs">
            <Select
              statusType={isLoading ? "loading" : "finished"}
              placeholder="Choose an AWS KMS key"
              empty="No customer managed keys"
              selectedOption={chosen ? { value: chosen.arn, label: chosen.alias ?? chosen.id } : null}
              options={keys.map((k) => ({ value: k.arn, label: k.alias ?? k.id, description: k.description || k.arn }))}
              onChange={({ detail }) => onChange({ ...value, keyArn: detail.selectedOption.value! })}
            />
            <Input value={value.keyArn} placeholder="arn:aws:kms:us-east-1:000000000000:key/..." ariaLabel="KMS key ARN" onChange={({ detail }) => onChange({ ...value, keyArn: detail.value.trim() })} />
          </SpaceBetween>
        </FormField>
      )}
    </SpaceBetween>
  );
}

export const encryptionFormError = (e: EncryptionForm) =>
  e.type === "CUSTOMER_MANAGED" && !e.keyArn.startsWith("arn:aws:kms:") ? "Choose an AWS KMS key, or enter its ARN." : null;

// ---------- Indexes ----------

export interface IndexForm {
  partitionKey: KeyAttribute;
  sortKey: KeyAttribute;
  name: string;
  /** Until the name is edited, it follows the keys, as the console's does. */
  nameEdited: boolean;
  projection: Projection;
  nonKeyAttributes: string[];
}

export const newIndexForm = (): IndexForm => ({
  partitionKey: { name: "", type: "S" },
  sortKey: { name: "", type: "S" },
  name: "",
  nameEdited: false,
  projection: "ALL",
  nonKeyAttributes: [],
});

export function indexFormError(f: IndexForm, local: boolean): string | null {
  if (!local) {
    const e = keyError(f.partitionKey, "Partition key");
    if (e) return e;
  }
  const s = keyError(f.sortKey, "Sort key", !local);
  if (s) return s;
  if (local && !f.sortKey.name) return "Enter the sort key name.";
  if (indexNameError(f.name)) return indexNameError(f.name);
  if (f.projection === "INCLUDE" && !f.nonKeyAttributes.length) return "Add at least one projected attribute, or choose another projection.";
  return null;
}

export const indexValue = (f: IndexForm) => ({
  name: f.name,
  partitionKey: f.partitionKey,
  sortKey: f.sortKey.name ? f.sortKey : undefined,
  projection: f.projection,
  nonKeyAttributes: f.nonKeyAttributes,
});

/** Index details and attribute projections, shared by "Create global index", "Create local index" and the Create index page. */
export function IndexFields({ value, onChange, local, tablePartitionKey }: { value: IndexForm; onChange: (f: IndexForm) => void; local?: boolean; tablePartitionKey?: KeyAttribute }) {
  const [attribute, setAttribute] = useState("");
  const set = (next: IndexForm) =>
    onChange(next.nameEdited ? next : { ...next, name: next.partitionKey.name || next.sortKey.name ? defaultIndexName(local ? next.sortKey.name : next.partitionKey.name, local ? undefined : next.sortKey.name || undefined) : "" });
  return (
    <SpaceBetween size="l">
      {local ? (
        <FormField label="Partition key" description="A local index has the same partition key as the table.">
          <Input value={tablePartitionKey ? keyLabel(tablePartitionKey) : ""} readOnly />
        </FormField>
      ) : (
        <KeyInput label="Partition key" value={value.partitionKey} onChange={(partitionKey) => set({ ...value, partitionKey })} />
      )}
      <KeyInput label="Sort key" optional={!local} value={value.sortKey} onChange={(sortKey) => set({ ...value, sortKey })} />
      <FormField label="Index name" constraintText="Between 3 and 255 characters. Only A-Z, a-z, 0-9, underscore characters, hyphens, and periods allowed.">
        <Input value={value.name} onChange={({ detail }) => onChange({ ...value, name: detail.value, nameEdited: true })} />
      </FormField>
      <FormField label="Attribute projections" description="A projection is the set of attributes that is copied from a table into a secondary index.">
        <RadioGroup value={value.projection} onChange={({ detail }) => onChange({ ...value, projection: detail.value as Projection })} items={PROJECTIONS} />
      </FormField>
      {value.projection === "INCLUDE" && (
        <FormField label="Projected attributes" description="The key attributes are always projected. Add the other attributes to copy into the index.">
          <SpaceBetween size="xs">
            <SpaceBetween direction="horizontal" size="xs">
              <Input value={attribute} placeholder="Attribute name" ariaLabel="Projected attribute name" onChange={({ detail }) => setAttribute(detail.value)} />
              <Button
                disabled={!attribute || value.nonKeyAttributes.includes(attribute)}
                onClick={() => {
                  onChange({ ...value, nonKeyAttributes: [...value.nonKeyAttributes, attribute] });
                  setAttribute("");
                }}
              >
                Add attribute
              </Button>
            </SpaceBetween>
            <TokenGroup
              items={value.nonKeyAttributes.map((a) => ({ label: a, dismissLabel: `Remove ${a}` }))}
              onDismiss={({ detail }) => onChange({ ...value, nonKeyAttributes: value.nonKeyAttributes.filter((_, i) => i !== detail.itemIndex) })}
            />
          </SpaceBetween>
        </FormField>
      )}
    </SpaceBetween>
  );
}

// ---------- Delete table ----------

export function DeleteTableModal({ table, onDismiss, onDeleted }: { table: string; onDismiss: () => void; onDeleted: () => void }) {
  const run = useAction();
  const [alarms, setAlarms] = useState(true);
  const [backup, setBackup] = useState(false);
  const [backupName, setBackupName] = useState(`${table}-backup`);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  return (
    <Modal
      visible
      header={`Delete table: ${table}`}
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
              disabled={typed !== "confirm" || (backup && !backupName)}
              onClick={async () => {
                setBusy(true);
                const query = new URLSearchParams({ ...(alarms ? { alarms: "1" } : {}), ...(backup ? { backup: backupName } : {}) });
                const done = await run(
                  () => api(`/api/dynamodb/tables/${table}?${query}`, { method: "DELETE" }),
                  `The request to delete the "${table}" table has been submitted successfully.`,
                  { successPath: "/dynamodb", inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  await refreshTable(table);
                  onDeleted();
                } else setError(done.error);
              }}
            >
              Delete
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box>Deleting a table removes it and all of its items. You can&apos;t undo this action.</Box>
        <Checkbox checked={alarms} onChange={({ detail }) => setAlarms(detail.checked)}>
          Delete all CloudWatch alarms for {table}.
        </Checkbox>
        <Checkbox checked={backup} onChange={({ detail }) => setBackup(detail.checked)}>
          Create an on-demand backup of {table} before deleting it.
        </Checkbox>
        {backup && (
          <FormField label="Backup name">
            <Input value={backupName} onChange={({ detail }) => setBackupName(detail.value)} />
          </FormField>
        )}
        <FormField label={<>To confirm the deletion, type <i>confirm</i> in the box.</>}>
          <Input value={typed} placeholder="confirm" onChange={({ detail }) => setTyped(detail.value)} />
        </FormField>
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}
