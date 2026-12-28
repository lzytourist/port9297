"use client";

import { useState } from "react";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Textarea from "@cloudscape-design/components/textarea";
import { invalidate } from "@/components/InstanceProvider";
import { S3TagsEditor } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { tagsError } from "@/lib/ec2";
import {
  DEMO_TEMPLATES,
  kinesisStatusIndicator,
  partitionKeyError,
  type TagPair,
} from "@/lib/kinesis";

// ---------- Breadcrumbs & Navigation Helpers ----------

export function kinesisCrumbs(section?: "streams", ...pages: { text: string; href: string }[]) {
  return [
    { text: "Kinesis", href: "/kinesis" },
    ...(section === "streams" ? [{ text: "Data streams", href: "/kinesis/streams" }] : []),
    ...pages,
  ];
}

export function firehoseCrumbs(...pages: { text: string; href: string }[]) {
  return [
    { text: "Kinesis", href: "/kinesis" },
    { text: "Data Firehose", href: "/firehose" },
    ...pages,
  ];
}

export const dataStreamHref = (name: string, tab?: string) =>
  `/kinesis/streams/stream?name=${encodeURIComponent(name)}${tab ? `&tab=${tab}` : ""}`;

export const firehoseHref = (name: string, tab?: string) =>
  `/firehose/stream?name=${encodeURIComponent(name)}${tab ? `&tab=${tab}` : ""}`;

export const s3BucketHref = (bucket: string) => `/s3/buckets/${encodeURIComponent(bucket)}`;

export const s3ObjectHref = (bucket: string, key: string) =>
  `/s3/buckets/${encodeURIComponent(bucket)}/object?key=${encodeURIComponent(key)}`;

export const lambdaFnHref = (arnOrName: string) => {
  const name = arnOrName.includes(":function:") ? arnOrName.split(":function:")[1].split(":")[0] : arnOrName;
  return `/lambda/functions/${encodeURIComponent(name)}`;
};

export const iamRoleHref = (arn: string) => {
  const name = arn.includes("/") ? arn.slice(arn.lastIndexOf("/") + 1) : arn;
  return `/iam/roles/details/${encodeURIComponent(name)}`;
};

export async function refreshKinesis() {
  await Promise.all([
    invalidate("/api/kinesis/dashboard"),
    invalidate("/api/kinesis/streams"),
    invalidate("/api/kinesis/stream"),
    invalidate("/api/firehose/streams"),
    invalidate("/api/firehose/stream"),
    invalidate("/api/firehose/records"),
    invalidate("/api/cloudwatch/firehose"),
    invalidate("/api/dynamodb/resources"),
    invalidate("/api/overview"),
  ]);
}

export const copyable = (v?: string | number) =>
  v !== undefined && v !== "" ? (
    <CopyToClipboard variant="inline" textToCopy={String(v)} copySuccessText="Copied" copyErrorText="Couldn't copy" />
  ) : (
    "-"
  );

export function KinesisStatusIndicator({ status }: { status: string }) {
  const s = kinesisStatusIndicator(status);
  return <StatusIndicator type={s.type}>{s.label}</StatusIndicator>;
}

// ---------- Put Records Modal (Kinesis Data Streams) ----------

export function PutStreamRecordsModal(props: {
  streamName: string;
  onDismiss: () => void;
  onDone: () => void;
}) {
  const [mode, setMode] = useState<"single" | "demo">("single");
  const [partitionKey, setPartitionKey] = useState("pk-1");
  const [data, setData] = useState('{"event":"hello","value":42}');
  const [templateId, setTemplateId] = useState(DEMO_TEMPLATES[0].id);

  const selectedTemplate = DEMO_TEMPLATES.find((t) => t.id === templateId) ?? DEMO_TEMPLATES[0];
  const problem =
    mode === "single"
      ? partitionKeyError(partitionKey.trim()) || (!data.trim() ? "Enter a record payload." : null)
      : null;

  return (
    <FormModal
      title={`Put records to ${props.streamName}`}
      submitLabel={mode === "demo" ? `Send ${selectedTemplate.records.length} demo records` : "Put record"}
      size="large"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const records =
          mode === "demo"
            ? selectedTemplate.records
            : [{ partitionKey: partitionKey.trim(), data }];
        const res = await run(
          () =>
            api<{ failedCount: number; results: { shardId: string; sequenceNumber: string }[] }>("/api/kinesis/records", {
              method: "POST",
              body: JSON.stringify({ streamName: props.streamName, records }),
            }),
          (r) =>
            records.length === 1
              ? `Put record to ${r.results[0]?.shardId || "shard"} (seq ${r.results[0]?.sequenceNumber || ""}).`
              : `Put ${records.length - r.failedCount}/${records.length} records to ${props.streamName}.`,
          { inlineError: true },
        );
        if (res.ok) {
          props.onDone();
        }
        return res;
      }}
    >
      <FormField label="Input mode">
        <RadioGroup
          value={mode}
          onChange={({ detail }) => setMode(detail.value === "demo" ? "demo" : "single")}
          items={[
            { value: "single", label: "Single record", description: "Calls kinesis:PutRecord with a partition key and payload." },
            { value: "demo", label: "Demo batch (3 records)", description: "Calls kinesis:PutRecords with realistic sample JSON events." },
          ]}
        />
      </FormField>

      {mode === "single" ? (
        <SpaceBetween size="m">
          <FormField label="Partition key" description="Determines which shard stores the record (1–256 chars).">
            <Input value={partitionKey} onChange={({ detail }) => setPartitionKey(detail.value)} />
          </FormField>
          <FormField label="Record data (UTF-8 / JSON)">
            <Textarea rows={6} value={data} onChange={({ detail }) => setData(detail.value)} />
          </FormField>
        </SpaceBetween>
      ) : (
        <SpaceBetween size="m">
          <FormField label="Demo dataset">
            <Select
              selectedOption={{ value: selectedTemplate.id, label: selectedTemplate.label }}
              options={DEMO_TEMPLATES.map((t) => ({ value: t.id, label: t.label }))}
              onChange={({ detail }) => setTemplateId(detail.selectedOption.value ?? DEMO_TEMPLATES[0].id)}
            />
          </FormField>
          <Box variant="code" fontSize="body-s">
            {selectedTemplate.records.map((r) => `[${r.partitionKey}] ${r.data}`).join("\n")}
          </Box>
        </SpaceBetween>
      )}
    </FormModal>
  );
}

// ---------- Test Firehose Modal (DirectPut) ----------

export function TestFirehoseModal(props: {
  streamName: string;
  bucketName?: string;
  prefix?: string;
  onDismiss: () => void;
  onDone: () => void;
}) {
  const [mode, setMode] = useState<"demo" | "custom">("demo");
  const [templateId, setTemplateId] = useState(DEMO_TEMPLATES[0].id);
  const [customLines, setCustomLines] = useState('{"event":"test","source":"port9297"}');
  const [appendNewline, setAppendNewline] = useState(true);

  const selectedTemplate = DEMO_TEMPLATES.find((t) => t.id === templateId) ?? DEMO_TEMPLATES[0];
  const parsedCustom = customLines
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const problem = mode === "custom" && !parsedCustom.length ? "Enter at least one non-empty line." : null;

  return (
    <FormModal
      title={`Test with demo data: ${props.streamName}`}
      submitLabel={mode === "demo" ? `Send ${selectedTemplate.records.length} demo records` : `Send ${parsedCustom.length} record(s)`}
      size="large"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const records = mode === "demo" ? selectedTemplate.records.map((r) => r.data) : parsedCustom;
        const res = await run(
          () =>
            api<{ failedCount: number; count: number }>("/api/firehose/records", {
              method: "POST",
              body: JSON.stringify({ name: props.streamName, records, appendNewline }),
            }),
          (r) =>
            `Sent ${r.count - r.failedCount}/${r.count} record(s) to ${props.streamName}.${
              props.bucketName ? ` Records will flush to s3://${props.bucketName}/${props.prefix ?? ""} after the buffer interval.` : ""
            }`,
          { inlineError: true },
        );
        if (res.ok) {
          props.onDone();
        }
        return res;
      }}
    >
      <FormField label="Payload source">
        <RadioGroup
          value={mode}
          onChange={({ detail }) => setMode(detail.value === "custom" ? "custom" : "demo")}
          items={[
            { value: "demo", label: "Demo batch (3 JSON events)", description: "Calls firehose:PutRecordBatch with realistic sample events." },
            { value: "custom", label: "Custom records (one record per line)", description: "Calls firehose:PutRecord (1 line) or PutRecordBatch (multiple lines)." },
          ]}
        />
      </FormField>

      {mode === "demo" ? (
        <SpaceBetween size="m">
          <FormField label="Demo dataset">
            <Select
              selectedOption={{ value: selectedTemplate.id, label: selectedTemplate.label }}
              options={DEMO_TEMPLATES.map((t) => ({ value: t.id, label: t.label }))}
              onChange={({ detail }) => setTemplateId(detail.selectedOption.value ?? DEMO_TEMPLATES[0].id)}
            />
          </FormField>
          <Box variant="code" fontSize="body-s">
            {selectedTemplate.records.map((r) => r.data).join("\n")}
          </Box>
        </SpaceBetween>
      ) : (
        <FormField label="Records (one record per line)">
          <Textarea rows={6} value={customLines} onChange={({ detail }) => setCustomLines(detail.value)} />
        </FormField>
      )}

      <Checkbox checked={appendNewline} onChange={({ detail }) => setAppendNewline(detail.checked)}>
        Append newline (\n) to each record for NDJSON readability in S3
      </Checkbox>
    </FormModal>
  );
}

// ---------- Shared Tags Tab ----------

export function KinesisTagsTab(props: {
  endpoint: "/api/kinesis/stream" | "/api/firehose/stream";
  streamName: string;
  tags: TagPair[];
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<TagPair[]>(props.tags);

  return (
    <>
      <Table
        items={props.tags}
        trackBy="key"
        header={
          <Header
            variant="h2"
            counter={`(${props.tags.length})`}
            actions={
              <Button
                onClick={() => {
                  setDraft(props.tags.map((t) => ({ ...t })));
                  setEditing(true);
                }}
              >
                Manage tags
              </Button>
            }
          >
            Tags
          </Header>
        }
        columnDefinitions={[
          { id: "key", header: "Key", cell: (t) => t.key },
          { id: "value", header: "Value", cell: (t) => t.value || "-" },
        ]}
        empty={<Box textAlign="center">No tags.</Box>}
      />
      {editing && (
        <FormModal
          title="Manage tags"
          submitLabel="Save"
          size="large"
          problem={tagsError(draft)}
          onDismiss={() => setEditing(false)}
          onSubmit={async (run) => {
            const res = await run(
              () =>
                api(props.endpoint, {
                  method: "PATCH",
                  body: JSON.stringify({ name: props.streamName, kind: "tags", tags: draft }),
                }),
              "Tags updated.",
              { inlineError: true },
            );
            if (res.ok) {
              setEditing(false);
              props.onSaved();
            }
            return res;
          }}
        >
          <S3TagsEditor tags={draft} onChange={setDraft} max={50} />
        </FormModal>
      )}
    </>
  );
}
