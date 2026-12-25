"use client";

import Alert from "@cloudscape-design/components/alert";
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

interface Choice {
  mode: "choose" | "enter";
  arn: string;
}

function TopicPicker({ value, onChange }: { value: Choice; onChange: (v: Choice) => void }) {
  const { data, isLoading } = useApi<{ topics: { name: string; arn: string }[] }>("/api/sqs/topics");
  const options = (data?.topics ?? []).map((t) => ({ value: t.arn, label: t.name, description: t.arn }));
  return (
    <SpaceBetween size="xs">
      <RadioGroup
        value={value.mode}
        onChange={({ detail }) => onChange({ mode: detail.value as Choice["mode"], arn: "" })}
        items={[
          { value: "choose", label: "Specify an Amazon SNS topic available for this queue" },
          { value: "enter", label: "Enter Amazon SNS topic ARN" },
        ]}
      />
      {value.mode === "choose" ? (
        <Select
          ariaLabel="Amazon SNS topic"
          placeholder="Choose a topic"
          empty="No topics in this Region"
          filteringType="auto"
          statusType={isLoading ? "loading" : "finished"}
          selectedOption={options.find((o) => o.value === value.arn) ?? null}
          options={options}
          onChange={({ detail }) => onChange({ ...value, arn: detail.selectedOption.value! })}
        />
      ) : (
        <Input value={value.arn} ariaLabel="Amazon SNS topic ARN" placeholder="arn:aws:sns:region:account:topic-name" onChange={({ detail }) => onChange({ ...value, arn: detail.value })} />
      )}
    </SpaceBetween>
  );
}

export default function SubscribePage() {
  return (
    <QueueActionPage<Choice>
      title="Subscribe to Amazon SNS topic"
      description="Messages published to the topic are delivered to this queue."
      tab="subscriptions"
      initial={{ mode: "choose", arn: "" }}
      error={(v) => (!/^arn:aws:sns:[a-z0-9-]+:\d{12}:.+/.test(v.arn) ? "Choose an Amazon SNS topic, or enter its ARN." : null)}
      render={(v, set) => (
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Amazon SNS topic</Header>}>
            <FormField label="Amazon SNS topic">
              <TopicPicker value={v} onChange={set} />
            </FormField>
          </Container>
          <Alert type="info">
            Saving also adds a statement to this queue&apos;s access policy that lets the topic send messages to the queue. Without it, the topic can&apos;t deliver.
          </Alert>
        </SpaceBetween>
      )}
      submit={(q, v) => api(queuePath(q.name, "subscriptions"), { method: "POST", body: JSON.stringify({ topicArn: v.arn }) })}
      success="The queue was subscribed to the topic."
      saveLabel="Save"
    />
  );
}
