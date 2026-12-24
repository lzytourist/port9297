"use client";

import Alert from "@cloudscape-design/components/alert";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { useApi } from "@/components/InstanceProvider";
import { configHref, FunctionEditPage } from "@/components/lambda";
import { api } from "@/lib/api";
import type { FunctionSummary } from "@/lib/lambda";

type Kind = "queues" | "topics" | "functions" | "buses";

interface DestinationForm {
  condition: "OnSuccess" | "OnFailure";
  kind: Kind;
  arn: string;
}

const KINDS: { value: Kind; label: string }[] = [
  { value: "queues", label: "SQS queue" },
  { value: "topics", label: "SNS topic" },
  { value: "functions", label: "Lambda function" },
  { value: "buses", label: "EventBridge event bus" },
];

function DestinationPicker({ kind, value, self, onChange }: { kind: Kind; value: string; self: string; onChange: (arn: string) => void }) {
  const resources = useApi<{ resources: { name: string; arn: string }[] }>(kind === "functions" ? null : `/api/lambda/resources?type=${kind}`);
  const functions = useApi<{ functions: FunctionSummary[] }>(kind === "functions" ? "/api/lambda/functions" : null);
  const items =
    kind === "functions"
      ? (functions.data?.functions ?? []).filter((f) => f.name !== self).map((f) => ({ name: f.name, arn: f.arn }))
      : (resources.data?.resources ?? []);
  const chosen = items.find((r) => r.arn === value);
  return (
    <FormField label="Destination" description="Choose the resource to send the invocation record to.">
      <Select
        statusType={resources.isLoading || functions.isLoading ? "loading" : "finished"}
        empty="Nothing to choose"
        filteringType="auto"
        placeholder="Choose a destination"
        selectedOption={chosen ? { value: chosen.arn, label: chosen.name } : null}
        options={items.map((r) => ({ value: r.arn, label: r.name, description: r.arn }))}
        onChange={({ detail }) => onChange(detail.selectedOption.value!)}
      />
    </FormField>
  );
}

export default function AddDestinationPage() {
  return (
    <FunctionEditPage<DestinationForm>
      title="Add destination"
      back={(n) => configHref(n, "destinations")}
      initial={() => ({ condition: "OnFailure", kind: "queues", arn: "" })}
      render={(f, set, { details: { config } }) => (
        <Container header={<Header variant="h2">Destination configuration</Header>}>
          <SpaceBetween size="l">
            <FormField label="Source" description="Destinations here receive records of asynchronous invocations.">
              <RadioGroup
                value="async"
                items={[
                  { value: "async", label: "Asynchronous invocation" },
                  { value: "esm", label: "Event source mapping invocation", description: "Not available here.", disabled: true },
                ]}
              />
            </FormField>
            <FormField label="Condition">
              <RadioGroup
                value={f.condition}
                onChange={({ detail }) => set({ ...f, condition: detail.value as DestinationForm["condition"] })}
                items={[
                  { value: "OnFailure", label: "On failure" },
                  { value: "OnSuccess", label: "On success" },
                ]}
              />
            </FormField>
            <FormField label="Destination type">
              <Select
                selectedOption={KINDS.find((k) => k.value === f.kind)!}
                options={KINDS}
                onChange={({ detail }) => set({ ...f, kind: detail.selectedOption.value as Kind, arn: "" })}
              />
            </FormField>
            <DestinationPicker kind={f.kind} value={f.arn} self={config.name} onChange={(arn) => set({ ...f, arn })} />
            <Alert type="info">
              The function&apos;s execution role needs permission to send to the destination, for example sqs:SendMessage
              for a queue. AWS Emulator checks this when you save, as AWS does.
            </Alert>
          </SpaceBetween>
        </Container>
      )}
      error={(f) => (!f.arn ? "Choose a destination." : null)}
      submit={(name, f) =>
        api(`/api/lambda/functions/${name}/settings`, { method: "PUT", body: JSON.stringify({ setting: "addDestination", value: { condition: f.condition, arn: f.arn } }) })
      }
      success="The destination was successfully added."
    />
  );
}
