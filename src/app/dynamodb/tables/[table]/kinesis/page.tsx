"use client";

import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { ConsoleLink } from "@/components/ConsoleLink";
import { TableEditPage } from "@/components/dynamodb";
import { useApi } from "@/components/InstanceProvider";

interface Form {
  streamArn: string;
  precision: "MILLISECOND" | "MICROSECOND";
}

function Streams({ value, onChange }: { value: string; onChange: (arn: string) => void }) {
  const { data, isLoading } = useApi<{ streams: { name: string; arn: string; status: string }[] }>("/api/dynamodb/resources?type=kinesis");
  const chosen = data?.streams.find((s) => s.arn === value);
  return (
    <FormField
      label="Destination Kinesis data stream"
      description={
        <>
          Choose the data stream that receives the table&apos;s item-level changes.{" "}
          <ConsoleLink href="/kinesis/streams/create">Create a data stream</ConsoleLink>
        </>
      }
    >
      <Select
        statusType={isLoading ? "loading" : "finished"}
        placeholder="Choose a data stream"
        empty="No Kinesis data streams"
        selectedOption={chosen ? { value: chosen.arn, label: chosen.name } : null}
        options={(data?.streams ?? []).map((s) => ({ value: s.arn, label: s.name, description: s.status }))}
        onChange={({ detail }) => onChange(detail.selectedOption.value!)}
      />
    </FormField>
  );
}

export default function KinesisPage() {
  return (
    <TableEditPage<Form>
      title="Turn on Amazon Kinesis data stream"
      setting="kinesis"
      tab="streams"
      saveLabel="Turn on stream"
      initial={() => ({ streamArn: "", precision: "MICROSECOND" })}
      render={(f, set) => (
        <Container header={<Header variant="h2">Destination Kinesis data stream</Header>}>
          <SpaceBetween size="l">
            <Streams value={f.streamArn} onChange={(streamArn) => set({ ...f, streamArn })} />
            <FormField label="Approximate creation date time precision">
              <RadioGroup
                value={f.precision}
                onChange={({ detail }) => set({ ...f, precision: detail.value as Form["precision"] })}
                items={[
                  { value: "MICROSECOND", label: "Microsecond" },
                  { value: "MILLISECOND", label: "Millisecond" },
                ]}
              />
            </FormField>
          </SpaceBetween>
        </Container>
      )}
      error={(f) => (!f.streamArn ? "Choose a Kinesis data stream." : null)}
      success="Streaming to the Kinesis data stream is being turned on."
    />
  );
}
