"use client";

import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import DatePicker from "@cloudscape-design/components/date-picker";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Textarea from "@cloudscape-design/components/textarea";
import Tiles from "@cloudscape-design/components/tiles";
import TimeInput from "@cloudscape-design/components/time-input";
import Toggle from "@cloudscape-design/components/toggle";
import ConfirmModal from "@/components/ConfirmModal";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { useAction } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { DATA_TYPES, DEFAULT_SSM_KEY, valueLimit, type ParameterForm, type ParameterType, type PoliciesForm, type PolicyUnit } from "@/lib/ssm";

export const parameterPath = (name: string, part?: string, query = "") => `/api/ssm/parameter${part ? `/${part}` : ""}?name=${encodeURIComponent(name)}${query}`;

/** Marks the parameter list and every parameter's data as stale after a change. */
export async function refreshParameters() {
  await Promise.all([invalidate("/api/ssm/parameters"), invalidate("/api/ssm/parameter"), invalidate("/api/ssm/parameter/history")]);
}

export function parameterCrumbs(name?: string, page?: { text: string; href: string }) {
  return [
    { text: "AWS Systems Manager", href: "/ssm" },
    { text: "Parameter Store", href: "/ssm" },
    ...(name ? [{ text: name, href: `/ssm/parameter?name=${encodeURIComponent(name)}` }] : []),
    ...(page ? [page] : []),
  ];
}

export function DeleteParametersModal({ names, onDismiss, onDeleted }: { names: string[]; onDismiss: () => void; onDeleted: () => void }) {
  const run = useAction();
  return (
    <ConfirmModal
      visible
      title={names.length === 1 ? "Delete parameter" : `Delete ${names.length} parameters`}
      confirmLabel="Delete parameters"
      onDismiss={onDismiss}
      onConfirm={async () => {
        const r = await run(
          () => api<{ deleted: string[]; invalid: string[] }>("/api/ssm/parameters", { method: "DELETE", body: JSON.stringify({ names }) }),
          (x) => (x.invalid.length ? `Deleted ${x.deleted.length} parameters. These weren't found: ${x.invalid.join(", ")}.` : names.length === 1 ? `The parameter ${names[0]} was deleted.` : `${x.deleted.length} parameters were deleted.`),
        );
        if (r.ok) {
          await refreshParameters();
          onDeleted();
        }
      }}
    >
      <SpaceBetween size="s">
        <Box>Deleting a parameter removes all its versions. You can&apos;t restore them.</Box>
        <ul>
          {names.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </SpaceBetween>
    </ConfirmModal>
  );
}

function UnitSelect({ value, onChange, label }: { value: PolicyUnit; onChange: (u: PolicyUnit) => void; label: string }) {
  return (
    <Select
      ariaLabel={label}
      selectedOption={{ value, label: value }}
      options={[
        { value: "Days", label: "Days" },
        { value: "Hours", label: "Hours" },
      ]}
      onChange={({ detail }) => onChange(detail.selectedOption.value as PolicyUnit)}
    />
  );
}

function PolicyFields({ p, set }: { p: PoliciesForm; set: (p: PoliciesForm) => void }) {
  return (
    <SpaceBetween size="l">
      <SpaceBetween size="s">
        <Toggle checked={p.expiration.enabled} onChange={({ detail }) => set({ ...p, expiration: { ...p.expiration, enabled: detail.checked } })}>
          Expiration
        </Toggle>
        {p.expiration.enabled && (
          <ColumnLayout columns={2}>
            <FormField label="Expiration date" description="The parameter is deleted at this time (UTC).">
              <DatePicker value={p.expiration.date} placeholder="YYYY/MM/DD" onChange={({ detail }) => set({ ...p, expiration: { ...p.expiration, date: detail.value } })} />
            </FormField>
            <FormField label="Time (UTC)">
              <TimeInput value={p.expiration.time} format="hh:mm" placeholder="hh:mm" onChange={({ detail }) => set({ ...p, expiration: { ...p.expiration, time: detail.value } })} />
            </FormField>
          </ColumnLayout>
        )}
      </SpaceBetween>
      <SpaceBetween size="s">
        <Toggle checked={p.expirationNotification.enabled} onChange={({ detail }) => set({ ...p, expirationNotification: { ...p.expirationNotification, enabled: detail.checked } })}>
          Expiration notification
        </Toggle>
        {p.expirationNotification.enabled && (
          <FormField label="Notify before expiration" description="An EventBridge event is sent this long before the parameter expires.">
            <ColumnLayout columns={2}>
              <Input type="number" value={p.expirationNotification.before} ariaLabel="Notify before expiration" onChange={({ detail }) => set({ ...p, expirationNotification: { ...p.expirationNotification, before: detail.value } })} />
              <UnitSelect label="Notify before expiration unit" value={p.expirationNotification.unit} onChange={(unit) => set({ ...p, expirationNotification: { ...p.expirationNotification, unit } })} />
            </ColumnLayout>
          </FormField>
        )}
      </SpaceBetween>
      <SpaceBetween size="s">
        <Toggle checked={p.noChangeNotification.enabled} onChange={({ detail }) => set({ ...p, noChangeNotification: { ...p.noChangeNotification, enabled: detail.checked } })}>
          No change notification
        </Toggle>
        {p.noChangeNotification.enabled && (
          <FormField label="Notify if unchanged for" description="An EventBridge event is sent if the parameter isn't changed for this long.">
            <ColumnLayout columns={2}>
              <Input type="number" value={p.noChangeNotification.after} ariaLabel="Notify if unchanged for" onChange={({ detail }) => set({ ...p, noChangeNotification: { ...p.noChangeNotification, after: detail.value } })} />
              <UnitSelect label="Notify if unchanged for unit" value={p.noChangeNotification.unit} onChange={(unit) => set({ ...p, noChangeNotification: { ...p.noChangeNotification, unit } })} />
            </ColumnLayout>
          </FormField>
        )}
      </SpaceBetween>
    </SpaceBetween>
  );
}

/** The sections of Create parameter and Edit parameter. */
export function ParameterFormSections({ form: f, set, creating, wasAdvanced }: { form: ParameterForm; set: (f: ParameterForm) => void; creating: boolean; wasAdvanced?: boolean }) {
  const keys = useApi<{ keys: { id: string; arn: string; alias?: string }[] }>(f.type === "SecureString" && f.keySource === "current" ? "/api/dynamodb/resources?type=kms" : null);
  const keyOptions = [
    { value: DEFAULT_SSM_KEY, label: "alias/aws/ssm", description: "The AWS managed key for Systems Manager" },
    ...(keys.data?.keys ?? []).map((k) => ({ value: k.alias ? `alias/${k.alias.replace(/^alias\//, "")}` : k.id, label: k.alias ?? k.id, description: k.arn })),
  ];
  const limit = valueLimit(f.tier);
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Parameter details</Header>}>
        <SpaceBetween size="l">
          {creating && (
            <FormField
              label="Name"
              description="A name, or a hierarchy such as /dev/app/db-url. Names are case-sensitive."
              constraintText="Letters, numbers and _ . - /. Can't start with aws or ssm. A hierarchy can have up to 15 levels."
            >
              <Input value={f.name} placeholder="/Dev/DBServer/MySQL/db-string" onChange={({ detail }) => set({ ...f, name: detail.value })} />
            </FormField>
          )}
          <FormField label="Description - optional" constraintText="Up to 1,024 characters.">
            <Textarea value={f.description} rows={2} placeholder="Enter a description" onChange={({ detail }) => set({ ...f, description: detail.value })} />
          </FormField>
          <FormField label="Tier" description="Parameter Store has standard and advanced parameters. An advanced parameter can't go back to standard.">
            <Tiles
              value={f.tier}
              onChange={({ detail }) => set({ ...f, tier: detail.value as ParameterForm["tier"] })}
              items={[
                { value: "Standard", label: "Standard", description: "Up to 10,000 parameters. Values up to 4 KB. Parameter policies aren't available. No additional charge.", disabled: wasAdvanced },
                { value: "Advanced", label: "Advanced", description: "Up to 100,000 parameters. Values up to 8 KB. Parameter policies are available. Charges apply." },
              ]}
            />
          </FormField>
          <FormField label="Type" description={creating ? undefined : "The type can't be changed in the console."}>
            <RadioGroup
              value={f.type}
              onChange={({ detail }) => set({ ...f, type: detail.value as ParameterType })}
              items={[
                { value: "String", label: "String", description: "Any string value, such as abc123.", disabled: !creating },
                { value: "StringList", label: "StringList", description: "Comma-separated strings, such as abc123,def456.", disabled: !creating },
                { value: "SecureString", label: "SecureString", description: "Sensitive data, encrypted with an AWS KMS key.", disabled: !creating },
              ]}
            />
          </FormField>
          {f.type === "String" && (
            <FormField label="Data type" description="text accepts any value; aws:ec2:image is checked to be an AMI ID.">
              <Select
                selectedOption={DATA_TYPES.find((d) => d.value === f.dataType) ?? { value: f.dataType, label: f.dataType }}
                options={DATA_TYPES.map((d) => ({ ...d }))}
                onChange={({ detail }) => set({ ...f, dataType: detail.selectedOption.value! })}
              />
            </FormField>
          )}
          {f.type === "String" && f.dataType === "aws:ec2:image" && (
            <Alert type="warning">
              Amazon EC2 checks the AMI ID after the parameter is created, and Parameter Store drops it if the image doesn&apos;t exist. The emulator has no AMIs, so this parameter won&apos;t be kept.
            </Alert>
          )}
          {f.type === "SecureString" && (
            <SpaceBetween size="l">
              <FormField label="KMS key source">
                <RadioGroup
                  value={f.keySource}
                  onChange={({ detail }) => set({ ...f, keySource: detail.value as ParameterForm["keySource"], keyId: detail.value === "current" ? DEFAULT_SSM_KEY : "" })}
                  items={[
                    { value: "current", label: "My current account", description: "Use the default key for this account, or a key you created in it." },
                    { value: "other", label: "Another account", description: "Use a key from another account, by its ARN." },
                  ]}
                />
              </FormField>
              <FormField label="KMS Key ID">
                {f.keySource === "current" ? (
                  <Select
                    ariaLabel="KMS Key ID"
                    statusType={keys.isLoading ? "loading" : "finished"}
                    selectedOption={keyOptions.find((o) => o.value === f.keyId) ?? { value: f.keyId, label: f.keyId }}
                    options={keyOptions}
                    onChange={({ detail }) => set({ ...f, keyId: detail.selectedOption.value! })}
                  />
                ) : (
                  <Input value={f.keyId} ariaLabel="KMS Key ID" placeholder="arn:aws:kms:region:account:key/key-id" onChange={({ detail }) => set({ ...f, keyId: detail.value })} />
                )}
              </FormField>
            </SpaceBetween>
          )}
          <FormField label="Value" constraintText={`${f.value.length} of ${limit.toLocaleString()} characters.`}>
            <Textarea value={f.value} rows={5} placeholder={f.type === "StringList" ? "abc123,def456" : "Enter a value"} onChange={({ detail }) => set({ ...f, value: detail.value })} />
          </FormField>
        </SpaceBetween>
      </Container>
      {f.tier === "Advanced" && (
        <ExpandableSection variant="container" headerText="Parameter policies - optional" headerDescription="Delete the parameter at a set time, and send EventBridge notifications before it expires or when it hasn't changed." defaultExpanded={f.policies.expiration.enabled || f.policies.expirationNotification.enabled || f.policies.noChangeNotification.enabled}>
          <PolicyFields p={f.policies} set={(policies) => set({ ...f, policies })} />
        </ExpandableSection>
      )}
      {creating && (
        <ExpandableSection variant="container" headerText="Tags - optional" headerDescription="Labels for the parameter: a key and an optional value each." defaultExpanded={f.tags.length > 0}>
          <S3TagsEditor tags={f.tags} onChange={(tags) => set({ ...f, tags })} max={50} />
        </ExpandableSection>
      )}
    </SpaceBetween>
  );
}
