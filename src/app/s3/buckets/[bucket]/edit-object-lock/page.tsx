"use client";

import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { BucketEditPage, type BucketProperties } from "@/components/s3-bucket";

interface Retention {
  enabled: boolean;
  mode: "GOVERNANCE" | "COMPLIANCE";
  period: string;
  unit: "Days" | "Years";
}

export default function EditObjectLockPage() {
  return (
    <BucketEditPage<BucketProperties, Retention>
      tab="properties"
      title="Edit Object Lock"
      setting="objectLock"
      initial={(s) => {
        const r = s.objectLock?.retention;
        return {
          enabled: Boolean(r),
          mode: (r?.mode as Retention["mode"]) ?? "GOVERNANCE",
          period: String(r?.days ?? r?.years ?? 1),
          unit: r?.years ? "Years" : "Days",
        };
      }}
      render={(v, set) => (
        <Container
          header={
            <Header variant="h2" description="Automatically protect new objects put into this bucket from being deleted or overwritten.">
              Default retention
            </Header>
          }
        >
          <SpaceBetween size="l">
            <RadioGroup
              value={v.enabled ? "enable" : "disable"}
              onChange={({ detail }) => set({ ...v, enabled: detail.value === "enable" })}
              items={[
                { value: "disable", label: "Disable" },
                { value: "enable", label: "Enable" },
              ]}
            />
            {v.enabled && (
              <>
                <FormField label="Default retention mode">
                  <RadioGroup
                    value={v.mode}
                    onChange={({ detail }) => set({ ...v, mode: detail.value as Retention["mode"] })}
                    items={[
                      { value: "GOVERNANCE", label: "Governance", description: "Users with specific IAM permissions can overwrite or delete protected object versions during the retention period." },
                      { value: "COMPLIANCE", label: "Compliance", description: "No users can overwrite or delete protected object versions during the retention period." },
                    ]}
                  />
                </FormField>
                <FormField label="Default retention period">
                  <SpaceBetween direction="horizontal" size="xs">
                    <Input type="number" value={v.period} ariaLabel="Period" onChange={({ detail }) => set({ ...v, period: detail.value })} />
                    <Select
                      selectedOption={{ value: v.unit, label: v.unit }}
                      options={[
                        { value: "Days", label: "Days" },
                        { value: "Years", label: "Years" },
                      ]}
                      onChange={({ detail }) => set({ ...v, unit: detail.selectedOption.value as Retention["unit"] })}
                    />
                  </SpaceBetween>
                </FormField>
              </>
            )}
          </SpaceBetween>
        </Container>
      )}
      error={(v) => (v.enabled && (!Number.isInteger(Number(v.period)) || Number(v.period) < 1) ? "Enter a retention period of 1 or more." : null)}
      value={(v) => (v.enabled ? { mode: v.mode, period: Number(v.period), unit: v.unit } : null)}
      success="Successfully edited Object Lock configuration."
    />
  );
}
