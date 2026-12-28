"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { firehoseCrumbs, firehoseHref, refreshKinesis } from "@/components/kinesis";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { tagsError } from "@/lib/ec2";
import {
  FIREHOSE_COMPRESSIONS,
  firehoseBufferError,
  firehoseNameError,
  type DataStreamSummary,
  type FirehoseCompression,
  type FirehoseSourceType,
  type TagPair,
} from "@/lib/kinesis";

export default function CreateFirehoseStreamPage() {
  useBreadcrumbs(firehoseCrumbs({ text: "Create Firehose stream", href: "/firehose/create" }));
  const router = useRouter();
  const run = useAction();

  const { data: kinesisData } = useApi<{ streams: DataStreamSummary[] }>("/api/kinesis/streams");
  const { data: bucketsData } = useApi<{ buckets: { name: string }[] }>("/api/s3/buckets");
  const { data: lambdaData } = useApi<{ functions: { name: string; arn: string; runtime?: string }[] }>("/api/lambda/functions");
  const { data: rolesData } = useApi<{ roles: { name: string; arn: string }[] }>("/api/iam/roles");

  const [sourceType, setSourceType] = useState<FirehoseSourceType>("DirectPut");
  const [sourceKinesisArn, setSourceKinesisArn] = useState("");
  const [name, setName] = useState("");
  const [enableLambda, setEnableLambda] = useState(false);
  const [lambdaArn, setLambdaArn] = useState("");
  const [bucketName, setBucketName] = useState("");
  const [prefix, setPrefix] = useState("raw/");
  const [errorPrefix, setErrorPrefix] = useState("errors/");
  const [bufferSizeMBs, setBufferSizeMBs] = useState(1);
  const [bufferIntervalSeconds, setBufferIntervalSeconds] = useState(5);
  const [compressionFormat, setCompressionFormat] = useState<FirehoseCompression>("UNCOMPRESSED");
  const [roleMode, setRoleMode] = useState<"auto" | "existing">("auto");
  const [existingRoleArn, setExistingRoleArn] = useState("");
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const streams = kinesisData?.streams ?? [];
  const activeKinesisArn = sourceKinesisArn || streams[0]?.arn || "";
  const buckets = bucketsData?.buckets ?? [];
  const activeBucket = bucketName || buckets[0]?.name || "";
  const functions = lambdaData?.functions ?? [];
  const activeLambdaArn = lambdaArn || functions[0]?.arn || "";
  const roles = rolesData?.roles ?? [];
  const activeRoleArn = existingRoleArn || roles[0]?.arn || "";

  const problem =
    firehoseNameError(name.trim()) ||
    (sourceType === "KinesisStreamAsSource" && !activeKinesisArn ? "Choose a source Kinesis data stream." : null) ||
    (!activeBucket ? "Choose a destination S3 bucket (create one first if none exist)." : null) ||
    (enableLambda && !activeLambdaArn ? "Select a Lambda function for record transformation." : null) ||
    (roleMode === "existing" && !activeRoleArn ? "Select an existing IAM role or switch to automatic service role creation." : null) ||
    firehoseBufferError(bufferSizeMBs, bufferIntervalSeconds) ||
    tagsError(tags);

  async function onSubmit() {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    const res = await run(
      () =>
        api<{ name: string }>("/api/firehose/streams", {
          method: "POST",
          body: JSON.stringify({
            name: name.trim(),
            sourceType,
            sourceKinesisStreamArn: sourceType === "KinesisStreamAsSource" ? activeKinesisArn : undefined,
            bucketName: activeBucket,
            prefix: prefix.trim() || undefined,
            errorOutputPrefix: errorPrefix.trim() || undefined,
            bufferSizeMBs,
            bufferIntervalSeconds,
            compressionFormat,
            lambdaProcessorArn: enableLambda ? activeLambdaArn : undefined,
            roleArn: roleMode === "auto" ? "auto" : activeRoleArn,
            tags,
          }),
        }),
      (r) => `Firehose stream ${r.name} created.`,
      { inlineError: true, successPath: "/firehose/stream" },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    await refreshKinesis();
    router.push(firehoseHref(res.value.name));
  }

  return (
    <Form
      header={<Header variant="h1">Create Firehose stream</Header>}
      errorText={touched && problem ? problem : undefined}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/firehose")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void onSubmit()}>
            Create Firehose stream
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={error} />

        <Container header={<Header variant="h2">Choose source and destination</Header>}>
          <SpaceBetween size="m">
            <FormField label="Source">
              <Tiles
                value={sourceType}
                onChange={({ detail }) =>
                  setSourceType(detail.value === "KinesisStreamAsSource" ? "KinesisStreamAsSource" : "DirectPut")
                }
                items={[
                  {
                    value: "DirectPut",
                    label: "Direct PUT",
                    description: "Send records via PutRecord/PutRecordBatch, CloudWatch Metric Streams, SNS, or EventBridge.",
                  },
                  {
                    value: "KinesisStreamAsSource",
                    label: "Amazon Kinesis Data Streams",
                    description: "Continuously read records from an existing Kinesis data stream and deliver them to S3.",
                  },
                ]}
              />
            </FormField>

            {sourceType === "KinesisStreamAsSource" && (
              <FormField
                label="Kinesis data stream"
                description={<ConsoleLink href="/kinesis/streams/create">Create a Kinesis data stream</ConsoleLink>}
              >
                <Select
                  selectedOption={
                    streams.find((s) => s.arn === activeKinesisArn)
                      ? { value: activeKinesisArn, label: streams.find((s) => s.arn === activeKinesisArn)!.name }
                      : null
                  }
                  options={streams.map((s) => ({
                    value: s.arn,
                    label: s.name,
                    description: `${s.status} · ${s.mode}`,
                  }))}
                  placeholder="Select a Kinesis data stream"
                  empty="No Kinesis data streams — create one first"
                  onChange={({ detail }) => setSourceKinesisArn(detail.selectedOption.value ?? "")}
                />
              </FormField>
            )}

            <FormField
              label="Firehose stream name"
              constraintText="1 to 64 characters: letters, digits, underscores (_), hyphens (-), and periods (.)."
              errorText={touched ? (firehoseNameError(name.trim()) ?? undefined) : undefined}
            >
              <Input value={name} placeholder="PUT-S3-events" onChange={({ detail }) => setName(detail.value)} />
            </FormField>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Transform records — optional</Header>}>
          <SpaceBetween size="m">
            <Checkbox checked={enableLambda} onChange={({ detail }) => setEnableLambda(detail.checked)}>
              Turn on data transformation with AWS Lambda
            </Checkbox>
            {enableLambda && (
              <FormField
                label="AWS Lambda function"
                description="Invoked with { records: [{ recordId, data (base64) }] }; return { records: [{ recordId, result: 'Ok', data (base64) }] }."
              >
                <Select
                  selectedOption={
                    functions.find((f) => f.arn === activeLambdaArn)
                      ? { value: activeLambdaArn, label: functions.find((f) => f.arn === activeLambdaArn)!.name }
                      : null
                  }
                  options={functions.map((f) => ({
                    value: f.arn,
                    label: f.name,
                    description: f.runtime || f.arn,
                  }))}
                  placeholder="Select a Lambda function"
                  empty="No Lambda functions available"
                  onChange={({ detail }) => setLambdaArn(detail.selectedOption.value ?? "")}
                />
              </FormField>
            )}
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Destination settings (Amazon S3)</Header>}>
          <SpaceBetween size="m">
            <FormField
              label="S3 bucket"
              description={<ConsoleLink href="/s3/create">Create an S3 bucket</ConsoleLink>}
            >
              <Select
                selectedOption={activeBucket ? { value: activeBucket, label: activeBucket } : null}
                options={buckets.map((b) => ({ value: b.name, label: b.name }))}
                placeholder="Select an S3 bucket"
                empty="No S3 buckets — create one first"
                onChange={({ detail }) => setBucketName(detail.selectedOption.value ?? "")}
              />
            </FormField>

            <ColumnLayout columns={2}>
              <FormField label="S3 bucket prefix — optional" description="e.g. raw/ or logs/">
                <Input value={prefix} onChange={({ detail }) => setPrefix(detail.value)} />
              </FormField>
              <FormField label="S3 bucket error output prefix — optional" description="e.g. errors/">
                <Input value={errorPrefix} onChange={({ detail }) => setErrorPrefix(detail.value)} />
              </FormField>
            </ColumnLayout>

            <ColumnLayout columns={3}>
              <FormField label="Buffer size (MiB)" description="1 to 128 MiB.">
                <Input
                  type="number"
                  value={String(bufferSizeMBs)}
                  onChange={({ detail }) => setBufferSizeMBs(Number(detail.value))}
                />
              </FormField>
              <FormField
                label="Buffer interval (seconds)"
                description="1 to 900s (defaults to 5s here for fast local delivery; AWS default is 300s)."
              >
                <Input
                  type="number"
                  value={String(bufferIntervalSeconds)}
                  onChange={({ detail }) => setBufferIntervalSeconds(Number(detail.value))}
                />
              </FormField>
              <FormField label="Compression for data records">
                <Select
                  selectedOption={{ value: compressionFormat, label: compressionFormat }}
                  options={FIREHOSE_COMPRESSIONS.map((c) => ({ value: c, label: c }))}
                  onChange={({ detail }) =>
                    setCompressionFormat((detail.selectedOption.value as FirehoseCompression) ?? "UNCOMPRESSED")
                  }
                />
              </FormField>
            </ColumnLayout>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Service access (IAM role)</Header>}>
          <SpaceBetween size="m">
            <RadioGroup
              value={roleMode}
              onChange={({ detail }) => setRoleMode(detail.value === "existing" ? "existing" : "auto")}
              items={[
                {
                  value: "auto",
                  label: "Create or update a service role automatically (Recommended)",
                  description:
                    "Creates Port9297FirehoseServiceRole with permissions for S3 delivery, Kinesis reads, and Lambda transformations.",
                },
                {
                  value: "existing",
                  label: "Choose an existing IAM role",
                  description: "The role must authorize Firehose to access the destination S3 bucket (and source Kinesis stream).",
                },
              ]}
            />
            {roleMode === "existing" && (
              <FormField label="IAM role">
                <Select
                  selectedOption={
                    roles.find((r) => r.arn === activeRoleArn)
                      ? { value: activeRoleArn, label: roles.find((r) => r.arn === activeRoleArn)!.name }
                      : null
                  }
                  options={roles.map((r) => ({ value: r.arn, label: r.name, description: r.arn }))}
                  placeholder="Select an IAM role"
                  empty="No IAM roles available"
                  onChange={({ detail }) => setExistingRoleArn(detail.selectedOption.value ?? "")}
                />
              </FormField>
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
