"use client";

import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { useApi } from "@/components/InstanceProvider";
import { queuePath } from "@/components/sqs";
import { QueueActionPage } from "@/components/sqs-action-page";
import { api } from "@/lib/api";
import type { QueueSummary } from "@/lib/sqs";

interface Redrive {
  destination: "source" | "custom";
  arn: string;
  velocity: "system" | "custom";
  perSecond: string;
}

function DestinationPicker({ value, onChange, type, self }: { value: string; onChange: (arn: string) => void; type: string; self: string }) {
  const { data, isLoading } = useApi<{ queues: QueueSummary[] }>("/api/sqs/queues");
  const options = (data?.queues ?? []).filter((q) => q.type === type && q.name !== self).map((q) => ({ value: q.arn, label: q.name, description: q.arn }));
  return (
    <Select
      ariaLabel="Destination queue"
      placeholder="Choose a queue"
      filteringType="auto"
      statusType={isLoading ? "loading" : "finished"}
      selectedOption={options.find((o) => o.value === value) ?? null}
      options={options}
      onChange={({ detail }) => onChange(detail.selectedOption.value!)}
    />
  );
}

export default function RedrivePage() {
  return (
    <QueueActionPage<Redrive>
      title="Start DLQ redrive"
      description="Move messages from this dead-letter queue back to their source queues, or to another queue."
      tab="redrive"
      initial={{ destination: "source", arn: "", velocity: "system", perSecond: "50" }}
      error={(v, q) =>
        !q.deadLetterSources.length
          ? "This queue isn't a dead-letter queue for any source queue."
          : v.destination === "custom" && !v.arn
            ? "Choose a destination queue."
            : v.velocity === "custom" && !(Number.isInteger(Number(v.perSecond)) && Number(v.perSecond) >= 1 && Number(v.perSecond) <= 500)
              ? "Maximum messages per second must be between 1 and 500."
              : null
      }
      render={(v, set, q) => (
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Redrive configuration</Header>}>
            <FormField label="Message destination">
              <SpaceBetween size="xs">
                <RadioGroup
                  value={v.destination}
                  onChange={({ detail }) => set({ ...v, destination: detail.value as Redrive["destination"] })}
                  items={[
                    { value: "source", label: "Redrive to source queue(s)", description: `Each message goes back to the queue it came from: ${q.deadLetterSources.map((s) => s.name).join(", ") || "none"}.` },
                    { value: "custom", label: "Redrive to custom destination", description: `Another ${q.type === "fifo" ? "FIFO" : "standard"} queue.` },
                  ]}
                />
                {v.destination === "custom" && <DestinationPicker value={v.arn} onChange={(arn) => set({ ...v, arn })} type={q.type} self={q.name} />}
              </SpaceBetween>
            </FormField>
          </Container>
          <Container header={<Header variant="h2">Velocity control settings</Header>}>
            <SpaceBetween size="l">
              <RadioGroup
                value={v.velocity}
                onChange={({ detail }) => set({ ...v, velocity: detail.value as Redrive["velocity"] })}
                items={[
                  { value: "system", label: "System optimized", description: "Move messages as fast as SQS allows." },
                  { value: "custom", label: "Custom max velocity", description: "Limit how many messages are moved each second." },
                ]}
              />
              {v.velocity === "custom" && (
                <FormField label="Maximum messages per second" constraintText="1 to 500">
                  <Input type="number" value={v.perSecond} onChange={({ detail }) => set({ ...v, perSecond: detail.value })} />
                </FormField>
              )}
            </SpaceBetween>
          </Container>
        </SpaceBetween>
      )}
      submit={(q, v) =>
        api(queuePath(q.name, "redrive"), {
          method: "POST",
          body: JSON.stringify({ destinationArn: v.destination === "custom" ? v.arn : undefined, maxPerSecond: v.velocity === "custom" ? Number(v.perSecond) : undefined }),
        })
      }
      success="The DLQ redrive has started."
      saveLabel="Redrive messages"
    />
  );
}
