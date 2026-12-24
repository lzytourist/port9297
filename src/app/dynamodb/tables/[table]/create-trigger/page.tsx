"use client";

import Alert from "@cloudscape-design/components/alert";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { TableEditPage } from "@/components/dynamodb";
import { useApi } from "@/components/InstanceProvider";

interface Form {
  functionName: string;
  batchSize: string;
}

function Functions({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  const { data, isLoading } = useApi<{ functions: { name: string; runtime?: string }[] }>("/api/lambda/functions");
  return (
    <FormField label="AWS Lambda function" description="Choose the function that receives batches of the stream's records.">
      <Select
        statusType={isLoading ? "loading" : "finished"}
        placeholder="Choose a function"
        empty="No Lambda functions"
        filteringType="auto"
        selectedOption={value ? { value, label: value } : null}
        options={(data?.functions ?? []).map((f) => ({ value: f.name, label: f.name, description: f.runtime }))}
        onChange={({ detail }) => onChange(detail.selectedOption.value!)}
      />
    </FormField>
  );
}

export default function CreateTriggerPage() {
  return (
    <TableEditPage<Form>
      title="Create a trigger"
      setting="trigger"
      tab="streams"
      saveLabel="Create trigger"
      initial={() => ({ functionName: "", batchSize: "100" })}
      render={(f, set) => (
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Trigger details</Header>}>
            <SpaceBetween size="l">
              <Functions value={f.functionName} onChange={(functionName) => set({ ...f, functionName })} />
              <FormField label="Batch size" description="The largest number of records the function receives at once." constraintText="1 to 10000">
                <Input type="number" value={f.batchSize} onChange={({ detail }) => set({ ...f, batchSize: detail.value })} />
              </FormField>
            </SpaceBetween>
          </Container>
          <Alert type="info">
            The function&apos;s execution role needs permission to read the stream (dynamodb:DescribeStream, dynamodb:GetRecords,
            dynamodb:GetShardIterator and dynamodb:ListStreams). AWS Emulator checks this, as AWS does.
          </Alert>
        </SpaceBetween>
      )}
      error={(f) => (!f.functionName ? "Choose a Lambda function." : !/^\d+$/.test(f.batchSize) || Number(f.batchSize) < 1 || Number(f.batchSize) > 10000 ? "Batch size must be from 1 to 10000." : null)}
      value={(f) => ({ functionName: f.functionName, batchSize: Number(f.batchSize) })}
      success="The trigger was created."
    />
  );
}
