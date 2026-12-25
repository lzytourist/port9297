"use client";

import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { GroupEditPage } from "@/components/logs";
import { api } from "@/lib/api";
import { EVALUATION_FREQUENCIES } from "@/lib/logs";

interface Form {
  name: string;
  frequency: string;
  pattern: string;
  visibilityDays: string;
}

export default function AnomalyDetectorPage() {
  return (
    <GroupEditPage<Form>
      title="Configure anomaly detection"
      description="The detector learns this log group's usual event patterns, then reports anomalies such as new patterns or unusual volumes."
      tab="anomalies"
      initial={() => ({ name: "", frequency: "FIVE_MIN", pattern: "", visibilityDays: "21" })}
      render={(f, set) => (
        <Container header={<Header variant="h2">Detector details</Header>}>
          <SpaceBetween size="l">
            <FormField label={<>Detector name - <i>optional</i></>}>
              <Input value={f.name} onChange={({ detail }) => set({ ...f, name: detail.value })} />
            </FormField>
            <FormField label="Evaluation frequency" description="How often the detector looks for anomalies.">
              <Select selectedOption={EVALUATION_FREQUENCIES.find((x) => x.value === f.frequency)!} options={EVALUATION_FREQUENCIES} onChange={({ detail }) => set({ ...f, frequency: detail.selectedOption.value! })} />
            </FormField>
            <FormField label={<>Filter pattern - <i>optional</i></>} description="Only events that match are analyzed.">
              <Input value={f.pattern} onChange={({ detail }) => set({ ...f, pattern: detail.value })} />
            </FormField>
            <FormField label="Anomaly visibility time" description="Days an anomaly stays listed after it was last seen." constraintText="7 to 90 days">
              <Input type="number" value={f.visibilityDays} onChange={({ detail }) => set({ ...f, visibilityDays: detail.value })} />
            </FormField>
          </SpaceBetween>
        </Container>
      )}
      error={(f) => (!(Number.isInteger(Number(f.visibilityDays)) && Number(f.visibilityDays) >= 7 && Number(f.visibilityDays) <= 90) ? "Anomaly visibility time must be from 7 to 90 days." : null)}
      submit={(group, f) => api("/api/logs/anomaly-detectors", { method: "POST", body: JSON.stringify({ group, detector: { ...f, visibilityDays: Number(f.visibilityDays) } }) })}
      success="The anomaly detector was created. It needs time to learn before it reports anomalies."
      saveLabel="Activate anomaly detection"
    />
  );
}
