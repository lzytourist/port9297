"use client";

import Alert from "@cloudscape-design/components/alert";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { useApi } from "@/components/InstanceProvider";
import { configHref, FunctionEditPage } from "@/components/lambda";
import { api } from "@/lib/api";
import { S3_EVENT_TYPES } from "@/lib/lambda";

interface TriggerForm {
  source: "" | "S3" | "SQS" | "DynamoDB";
  bucket: string;
  events: string[];
  prefix: string;
  suffix: string;
  acknowledged: boolean;
  queueArn: string;
  streamArn: string;
  batchSize: string;
  batchWindow: string;
  startingPosition: "LATEST" | "TRIM_HORIZON";
  enabled: boolean;
}

const SOURCES = [
  { value: "S3", label: "S3", description: "Run the function when objects are created or deleted in a bucket." },
  { value: "SQS", label: "SQS", description: "Run the function with batches of messages from a queue." },
  { value: "DynamoDB", label: "DynamoDB", description: "Run the function with batches of changes from a table's stream." },
];

function Resources(props: { type: "queues" | "streams"; label: string; description: string; value: string; onChange: (arn: string) => void; empty: string }) {
  const { data, isLoading } = useApi<{ resources: { name: string; arn: string }[] }>(`/api/lambda/resources?type=${props.type}`);
  const chosen = data?.resources.find((r) => r.arn === props.value);
  return (
    <FormField label={props.label} description={props.description}>
      <Select
        statusType={isLoading ? "loading" : "finished"}
        empty={props.empty}
        filteringType="auto"
        placeholder="Choose one"
        selectedOption={chosen ? { value: chosen.arn, label: chosen.name } : null}
        options={(data?.resources ?? []).map((r) => ({ value: r.arn, label: r.name, description: r.arn }))}
        onChange={({ detail }) => props.onChange(detail.selectedOption.value!)}
      />
    </FormField>
  );
}

function Buckets({ value, onChange }: { value: string; onChange: (b: string) => void }) {
  const { data, isLoading } = useApi<{ buckets: { name: string }[] }>("/api/s3/buckets");
  return (
    <FormField label="Bucket" description="Choose or enter the ARN of an S3 bucket that serves as the event source. The bucket must be in the same Region as the function.">
      <Select
        statusType={isLoading ? "loading" : "finished"}
        empty="No buckets"
        filteringType="auto"
        placeholder="Choose a bucket"
        selectedOption={value ? { value, label: `s3/${value}` } : null}
        options={(data?.buckets ?? []).map((b) => ({ value: b.name, label: `s3/${b.name}` }))}
        onChange={({ detail }) => onChange(detail.selectedOption.value!)}
      />
    </FormField>
  );
}

function triggerError(f: TriggerForm): string | null {
  if (!f.source) return "Choose a source.";
  if (f.source === "S3") {
    if (!f.bucket) return "Choose a bucket.";
    if (!f.events.length) return "Choose at least one event type.";
    if (!f.acknowledged) return "Acknowledge the recursive invocation warning.";
    return null;
  }
  if (f.source === "SQS" && !f.queueArn) return "Choose an SQS queue.";
  if (f.source === "DynamoDB" && !f.streamArn) return "Choose a DynamoDB table.";
  const max = f.source === "SQS" ? 10000 : 10000;
  if (!/^\d+$/.test(f.batchSize) || Number(f.batchSize) < 1 || Number(f.batchSize) > max) return `Batch size must be from 1 to ${max}.`;
  if (f.batchWindow && (!/^\d+$/.test(f.batchWindow) || Number(f.batchWindow) > 300)) return "Batch window must be from 0 to 300 seconds.";
  return null;
}

export default function AddTriggerPage() {
  return (
    <FunctionEditPage<TriggerForm>
      title="Add trigger"
      back={(n) => configHref(n, "triggers")}
      saveLabel="Add"
      initial={() => ({
        source: "",
        bucket: "",
        events: ["s3:ObjectCreated:*"],
        prefix: "",
        suffix: "",
        acknowledged: false,
        queueArn: "",
        streamArn: "",
        batchSize: "10",
        batchWindow: "",
        startingPosition: "LATEST",
        enabled: true,
      })}
      render={(f, set) => (
        <Container header={<Header variant="h2">Trigger configuration</Header>}>
          <SpaceBetween size="l">
            <FormField label="Select a source" description="AWS Emulator delivers events from these sources to functions.">
              <Select
                placeholder="Select a source"
                selectedOption={f.source ? SOURCES.find((s) => s.value === f.source)! : null}
                options={SOURCES}
                onChange={({ detail }) => {
                  const source = detail.selectedOption.value as TriggerForm["source"];
                  set({ ...f, source, batchSize: source === "DynamoDB" ? "100" : "10" });
                }}
              />
            </FormField>
            {f.source === "S3" && (
              <SpaceBetween size="l">
                <Buckets value={f.bucket} onChange={(bucket) => set({ ...f, bucket })} />
                <FormField label="Event types" description="Select the events that you want to have trigger the Lambda function.">
                  <Multiselect
                    selectedOptions={S3_EVENT_TYPES.filter((e) => f.events.includes(e.value))}
                    options={[...S3_EVENT_TYPES]}
                    placeholder="Choose event types"
                    onChange={({ detail }) => set({ ...f, events: detail.selectedOptions.map((o) => o.value!) })}
                  />
                </FormField>
                <FormField label={<>Prefix - <i>optional</i></>} description="Enter a single optional prefix to limit the notifications to objects with keys that start with matching characters.">
                  <Input value={f.prefix} placeholder="e.g. images/" onChange={({ detail }) => set({ ...f, prefix: detail.value })} />
                </FormField>
                <FormField label={<>Suffix - <i>optional</i></>} description="Enter a single optional suffix to limit the notifications to objects with keys that end with matching characters.">
                  <Input value={f.suffix} placeholder="e.g. .jpg" onChange={({ detail }) => set({ ...f, suffix: detail.value })} />
                </FormField>
                <Alert type="warning" header="Recursive invocation">
                  <SpaceBetween size="s">
                    <span>
                      If your function writes objects to the same bucket that triggers it, it can create a recursive loop
                      that runs the function again and again. Use a different bucket for output, or a prefix or suffix that
                      the output doesn&apos;t match.
                    </span>
                    <Checkbox checked={f.acknowledged} onChange={({ detail }) => set({ ...f, acknowledged: detail.checked })}>
                      I acknowledge that using the same S3 bucket for both input and output is not recommended and that this
                      configuration can cause recursive invocations, increased Lambda usage, and increased costs.
                    </Checkbox>
                  </SpaceBetween>
                </Alert>
                <Alert type="info">
                  Lambda will add the necessary permissions for Amazon S3 to invoke your Lambda function from this trigger.
                </Alert>
              </SpaceBetween>
            )}
            {f.source === "SQS" && (
              <SpaceBetween size="l">
                <Resources type="queues" label="SQS queue" description="Choose or enter the ARN of an SQS queue." value={f.queueArn} onChange={(queueArn) => set({ ...f, queueArn })} empty="No queues" />
                <Checkbox checked={f.enabled} onChange={({ detail }) => set({ ...f, enabled: detail.checked })} description="Select to activate the trigger now. Keep unchecked to create the trigger in a deactivated state.">
                  Activate trigger
                </Checkbox>
                <FormField label="Batch size" description="The maximum number of records in each batch to send to the function." constraintText="1 to 10000">
                  <Input type="number" value={f.batchSize} onChange={({ detail }) => set({ ...f, batchSize: detail.value })} />
                </FormField>
                <FormField label={<>Batch window - <i>optional</i></>} description="The maximum amount of time to gather records before invoking the function, in seconds." constraintText="0 to 300 seconds">
                  <Input type="number" value={f.batchWindow} onChange={({ detail }) => set({ ...f, batchWindow: detail.value })} />
                </FormField>
                <Alert type="info">
                  The function&apos;s execution role needs permission to read from the queue (sqs:ReceiveMessage,
                  sqs:DeleteMessage and sqs:GetQueueAttributes). AWS Emulator checks this, as AWS does.
                </Alert>
              </SpaceBetween>
            )}
            {f.source === "DynamoDB" && (
              <SpaceBetween size="l">
                <Resources type="streams" label="DynamoDB table" description="Choose a table that has DynamoDB Streams turned on." value={f.streamArn} onChange={(streamArn) => set({ ...f, streamArn })} empty="No tables with a stream" />
                <Checkbox checked={f.enabled} onChange={({ detail }) => set({ ...f, enabled: detail.checked })} description="Select to activate the trigger now. Keep unchecked to create the trigger in a deactivated state.">
                  Activate trigger
                </Checkbox>
                <FormField label="Batch size" description="The maximum number of records in each batch to send to the function." constraintText="1 to 10000">
                  <Input type="number" value={f.batchSize} onChange={({ detail }) => set({ ...f, batchSize: detail.value })} />
                </FormField>
                <FormField label="Starting position" description="The position in the stream from which to start reading.">
                  <RadioGroup
                    value={f.startingPosition}
                    onChange={({ detail }) => set({ ...f, startingPosition: detail.value as TriggerForm["startingPosition"] })}
                    items={[
                      { value: "LATEST", label: "Latest" },
                      { value: "TRIM_HORIZON", label: "Trim horizon" },
                    ]}
                  />
                </FormField>
                <FormField label={<>Batch window - <i>optional</i></>} description="The maximum amount of time to gather records before invoking the function, in seconds." constraintText="0 to 300 seconds">
                  <Input type="number" value={f.batchWindow} onChange={({ detail }) => set({ ...f, batchWindow: detail.value })} />
                </FormField>
                <Alert type="info">
                  The function&apos;s execution role needs permission to read the stream (dynamodb:DescribeStream,
                  dynamodb:GetRecords, dynamodb:GetShardIterator and dynamodb:ListStreams). AWS Emulator checks this, as AWS does.
                </Alert>
              </SpaceBetween>
            )}
          </SpaceBetween>
        </Container>
      )}
      error={triggerError}
      submit={(name, f) =>
        api(`/api/lambda/functions/${name}/triggers`, {
          method: "POST",
          body: JSON.stringify({ ...f, batchSize: Number(f.batchSize), batchWindow: f.batchWindow ? Number(f.batchWindow) : 0 }),
        })
      }
      success="The trigger was successfully added."
    />
  );
}
