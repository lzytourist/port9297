"use client";

import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Grid from "@cloudscape-design/components/grid";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { useApi } from "@/components/InstanceProvider";
import { GroupEditPage, putSetting } from "@/components/logs";
import {
  buildDataProtectionPolicy,
  dataProtectionError,
  MANAGED_DATA_IDENTIFIERS,
  parseDataProtectionPolicy,
  type DataProtectionForm,
  type LogGroupSummary,
} from "@/lib/logs";

function AuditDestinations({ value, onChange }: { value: DataProtectionForm; onChange: (f: DataProtectionForm) => void }) {
  const groups = useApi<{ groups: LogGroupSummary[] }>("/api/logs/groups");
  const buckets = useApi<{ buckets: { name: string }[] }>("/api/s3/buckets");
  const none = { value: "", label: "None" };
  return (
    <Container header={<Header variant="h2" description="Send a report of each finding of sensitive data to a destination.">Audit destination - optional</Header>}>
      <SpaceBetween size="l">
        <FormField label="Amazon CloudWatch Logs">
          <Select
            selectedOption={value.auditLogGroup ? { value: value.auditLogGroup, label: value.auditLogGroup } : none}
            options={[none, ...(groups.data?.groups ?? []).map((g) => ({ value: g.name, label: g.name }))]}
            filteringType="auto"
            onChange={({ detail }) => onChange({ ...value, auditLogGroup: detail.selectedOption.value ?? "" })}
          />
        </FormField>
        <FormField label="Amazon S3">
          <Select
            selectedOption={value.auditBucket ? { value: value.auditBucket, label: value.auditBucket } : none}
            options={[none, ...(buckets.data?.buckets ?? []).map((b) => ({ value: b.name, label: b.name }))]}
            filteringType="auto"
            onChange={({ detail }) => onChange({ ...value, auditBucket: detail.selectedOption.value ?? "" })}
          />
        </FormField>
      </SpaceBetween>
    </Container>
  );
}

export default function DataProtectionPage() {
  return (
    <GroupEditPage<DataProtectionForm>
      title="Data protection policy"
      description="Find sensitive data in this log group's events and mask it. Masked data shows as asterisks unless you use Temporary unmask."
      tab="data-protection"
      load="dataProtection"
      initial={(_, loaded) => parseDataProtectionPolicy((loaded as { document: string | null }).document ?? undefined)}
      render={(f, set) => (
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Data identifiers</Header>}>
            <SpaceBetween size="l">
              <FormField label="Managed data identifiers" description="Types of sensitive data that AWS knows how to find.">
                <Multiselect
                  selectedOptions={f.identifiers.map((i) => ({ value: i, label: i }))}
                  options={MANAGED_DATA_IDENTIFIERS.map((i) => ({ value: i, label: i }))}
                  filteringType="auto"
                  placeholder="Choose data identifiers"
                  onChange={({ detail }) => set({ ...f, identifiers: detail.selectedOptions.map((o) => o.value!) })}
                />
              </FormField>
              <FormField label={<>Custom data identifiers - <i>optional</i></>} description="Up to 10, each a name and a regular expression.">
                <SpaceBetween size="xs">
                  {f.custom.map((c, i) => (
                    <Grid key={i} gridDefinition={[{ colspan: 4 }, { colspan: 6 }, { colspan: 2 }]}>
                      <Input value={c.name} placeholder="Name" ariaLabel="Custom identifier name" onChange={({ detail }) => set({ ...f, custom: f.custom.map((x, j) => (j === i ? { ...x, name: detail.value } : x)) })} />
                      <Input value={c.regex} placeholder="Regular expression, such as EmployeeId-\d{6}" ariaLabel="Custom identifier regex" onChange={({ detail }) => set({ ...f, custom: f.custom.map((x, j) => (j === i ? { ...x, regex: detail.value } : x)) })} />
                      <Button onClick={() => set({ ...f, custom: f.custom.filter((_, j) => j !== i) })}>Remove</Button>
                    </Grid>
                  ))}
                  <Button disabled={f.custom.length >= 10} onClick={() => set({ ...f, custom: [...f.custom, { name: "", regex: "" }] })}>
                    Add custom data identifier
                  </Button>
                </SpaceBetween>
              </FormField>
            </SpaceBetween>
          </Container>
          <AuditDestinations value={f} onChange={set} />
        </SpaceBetween>
      )}
      error={dataProtectionError}
      submit={(name, f) => putSetting(name, "dataProtection", buildDataProtectionPolicy(f))}
      success="Data protection is activated for this log group."
      saveLabel="Activate data protection"
    />
  );
}
