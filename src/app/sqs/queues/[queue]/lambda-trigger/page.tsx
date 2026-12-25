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
import { durationLabel } from "@/lib/sqs";

interface Choice {
  mode: "choose" | "enter";
  arn: string;
}

function FunctionPicker({ value, onChange }: { value: Choice; onChange: (v: Choice) => void }) {
  const { data, isLoading } = useApi<{ functions: { name: string; arn: string }[] }>("/api/lambda/functions");
  const options = (data?.functions ?? []).map((f) => ({ value: f.arn, label: f.name, description: f.arn }));
  return (
    <SpaceBetween size="xs">
      <RadioGroup
        value={value.mode}
        onChange={({ detail }) => onChange({ mode: detail.value as Choice["mode"], arn: "" })}
        items={[
          { value: "choose", label: "Specify an AWS Lambda function" },
          { value: "enter", label: "Enter Lambda function ARN" },
        ]}
      />
      {value.mode === "choose" ? (
        <Select
          ariaLabel="Lambda function"
          placeholder="Choose a function"
          empty="No functions in this Region"
          filteringType="auto"
          statusType={isLoading ? "loading" : "finished"}
          selectedOption={options.find((o) => o.value === value.arn) ?? null}
          options={options}
          onChange={({ detail }) => onChange({ ...value, arn: detail.selectedOption.value! })}
        />
      ) : (
        <Input value={value.arn} ariaLabel="Lambda function ARN" placeholder="arn:aws:lambda:region:account:function:name" onChange={({ detail }) => onChange({ ...value, arn: detail.value })} />
      )}
    </SpaceBetween>
  );
}

export default function LambdaTriggerPage() {
  return (
    <QueueActionPage<Choice>
      title="Configure Lambda function trigger"
      description="The function is invoked with batches of this queue's messages. Messages are deleted when the function succeeds."
      tab="triggers"
      initial={{ mode: "choose", arn: "" }}
      error={(v) => (!/^arn:aws:lambda:[a-z0-9-]+:\d{12}:function:.+/.test(v.arn) ? "Choose a Lambda function, or enter its ARN." : null)}
      render={(v, set, q) => (
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Lambda function</Header>}>
            <FormField label="Lambda function">
              <FunctionPicker value={v} onChange={set} />
            </FormField>
          </Container>
          <Alert type="info">
            The function&apos;s execution role needs permission to receive and delete messages from this queue (sqs:ReceiveMessage, sqs:DeleteMessage, sqs:GetQueueAttributes). Set the queue&apos;s visibility timeout (now {durationLabel(Number(q.attributes.VisibilityTimeout))}) to at least six times the function&apos;s timeout.
          </Alert>
        </SpaceBetween>
      )}
      submit={(q, v) => api(queuePath(q.name, "triggers"), { method: "POST", body: JSON.stringify({ functionArn: v.arn }) })}
      success="The Lambda trigger was configured. It can take a minute to become enabled."
      saveLabel="Save"
    />
  );
}
