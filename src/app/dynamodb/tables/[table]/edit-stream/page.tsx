"use client";

import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import RadioGroup from "@cloudscape-design/components/radio-group";
import { TableEditPage } from "@/components/dynamodb";
import { STREAM_VIEW_TYPES, type StreamViewType } from "@/lib/dynamodb";

export default function EditStreamPage() {
  return (
    <TableEditPage<StreamViewType>
      title="Turn on DynamoDB stream"
      setting="stream"
      tab="streams"
      saveLabel="Turn on stream"
      initial={() => "NEW_AND_OLD_IMAGES"}
      render={(v, set) => (
        <Container header={<Header variant="h2" description="You can't change the view type later: turn the stream off and on again instead.">DynamoDB stream details</Header>}>
          <FormField label="View type" description="Choose the information that's written to the stream when an item in the table is modified.">
            <RadioGroup value={v} onChange={({ detail }) => set(detail.value as StreamViewType)} items={STREAM_VIEW_TYPES} />
          </FormField>
        </Container>
      )}
      success="The DynamoDB stream is being turned on."
    />
  );
}
