"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import { dataStreamHref, kinesisCrumbs, refreshKinesis } from "@/components/kinesis";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { Field, S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { tagsError } from "@/lib/ec2";
import {
  shardCountError,
  streamNameError,
  type StreamMode,
  type TagPair,
} from "@/lib/kinesis";

export default function CreateDataStreamPage() {
  useBreadcrumbs(kinesisCrumbs("streams", { text: "Create data stream", href: "/kinesis/streams/create" }));
  const router = useRouter();
  const run = useAction();

  const [name, setName] = useState("");
  const [mode, setMode] = useState<StreamMode>("ON_DEMAND");
  const [shardCount, setShardCount] = useState(2);
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const problem = streamNameError(name.trim()) || shardCountError(mode, shardCount) || tagsError(tags);

  async function onSubmit() {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    const res = await run(
      () =>
        api<{ name: string }>("/api/kinesis/streams", {
          method: "POST",
          body: JSON.stringify({
            name: name.trim(),
            mode,
            shardCount: mode === "PROVISIONED" ? shardCount : undefined,
            tags,
          }),
        }),
      (r) => `Data stream ${r.name} created.`,
      { inlineError: true, successPath: "/kinesis/streams/stream" },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    await refreshKinesis();
    router.push(dataStreamHref(res.value.name));
  }

  const validShards = Number.isInteger(shardCount) && shardCount >= 1 ? shardCount : 1;

  return (
    <Form
      header={<Header variant="h1">Create data stream</Header>}
      errorText={touched && problem ? problem : undefined}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/kinesis/streams")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void onSubmit()}>
            Create data stream
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={error} />

        <Container header={<Header variant="h2">Data stream configuration</Header>}>
          <FormField
            label="Data stream name"
            constraintText="1 to 128 characters: letters, digits, underscores (_), hyphens (-), and periods (.)."
            errorText={touched ? (streamNameError(name.trim()) ?? undefined) : undefined}
          >
            <Input value={name} placeholder="orders-stream" onChange={({ detail }) => setName(detail.value)} />
          </FormField>
        </Container>

        <Container header={<Header variant="h2">Data stream capacity</Header>}>
          <SpaceBetween size="m">
            <FormField label="Capacity mode">
              <Tiles
                value={mode}
                onChange={({ detail }) => setMode(detail.value === "PROVISIONED" ? "PROVISIONED" : "ON_DEMAND")}
                items={[
                  {
                    value: "ON_DEMAND",
                    label: "On-demand",
                    description: "Automatically manages shards for variable or unpredictable throughput.",
                  },
                  {
                    value: "PROVISIONED",
                    label: "Provisioned",
                    description: "Specify the exact number of shards and scale them manually with resharding.",
                  },
                ]}
              />
            </FormField>

            {mode === "PROVISIONED" && (
              <SpaceBetween size="m">
                <FormField
                  label="Number of open shards"
                  description="Each shard provides 1 MiB/sec (1,000 records/sec) of write capacity and 2 MiB/sec of read capacity."
                  errorText={touched ? (shardCountError(mode, shardCount) ?? undefined) : undefined}
                >
                  <Input
                    type="number"
                    value={String(shardCount)}
                    onChange={({ detail }) => setShardCount(Number(detail.value))}
                  />
                </FormField>
                <ColumnLayout columns={3} variant="text-grid">
                  <Field label="Write throughput">{`${validShards} MiB/sec`}</Field>
                  <Field label="Write records">{`${(validShards * 1000).toLocaleString()} records/sec`}</Field>
                  <Field label="Read throughput">{`${validShards * 2} MiB/sec`}</Field>
                </ColumnLayout>
              </SpaceBetween>
            )}
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Tags — optional</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
