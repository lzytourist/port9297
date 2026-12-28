"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SegmentedControl from "@cloudscape-design/components/segmented-control";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { METRIC_RANGES, MetricChart, type MetricSeries } from "@/components/dynamodb-table";
import { useApi } from "@/components/InstanceProvider";
import {
  copyable,
  dataStreamHref,
  firehoseCrumbs,
  firehoseHref,
  iamRoleHref,
  KinesisStatusIndicator,
  KinesisTagsTab,
  lambdaFnHref,
  refreshKinesis,
  s3BucketHref,
  s3ObjectHref,
  TestFirehoseModal,
} from "@/components/kinesis";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { formatBytes, formatDate } from "@/lib/format";
import {
  FIREHOSE_COMPRESSIONS,
  firehoseBufferError,
  pollKinesis,
  streamNameFromArn,
  type DeliveredS3Object,
  type FirehoseCompression,
  type FirehoseDetails,
} from "@/lib/kinesis";

export default function FirehoseDetailPage() {
  return (
    <Suspense>
      <FirehoseDetailView />
    </Suspense>
  );
}

function FirehoseDetailView() {
  const router = useRouter();
  const params = useSearchParams();
  const name = params.get("name") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "delivered");
  const run = useAction();

  const { data, error, isLoading, mutate } = useApi<FirehoseDetails>(
    name ? `/api/firehose/stream?name=${encodeURIComponent(name)}` : null,
    {
      refreshInterval: (d) => (d ? pollKinesis([d.status, d.encryptionStatus]) : 0),
    },
  );

  const [testing, setTesting] = useState(false);
  const [editingDest, setEditingDest] = useState(false);
  const [editingEnc, setEditingEnc] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useBreadcrumbs(firehoseCrumbs({ text: data?.name || name || "Stream", href: firehoseHref(name) }));

  if (isLoading) return <StatusIndicator type="loading">Loading Firehose stream</StatusIndicator>;
  if (error || !data) {
    return (
      <Alert type="error" header="Couldn't load Firehose stream">
        {error?.message}
      </Alert>
    );
  }

  const stream = data;
  const active = stream.status === "ACTIVE";
  const sourceKinesisName = stream.sourceKinesisStreamArn ? streamNameFromArn(stream.sourceKinesisStreamArn) : "";

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            {stream.sourceType === "DirectPut" && (
              <Button variant="primary" disabled={!active} onClick={() => setTesting(true)}>
                Test with demo data
              </Button>
            )}
            <Button onClick={() => setDeleting(true)}>Delete</Button>
          </SpaceBetween>
        }
      >
        {stream.name}
      </Header>

      <Container header={<Header variant="h2">Firehose stream details</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="ARN">{copyable(stream.arn)}</Field>
          <Field label="Status">
            <KinesisStatusIndicator status={stream.status} />
          </Field>
          <Field label="Source">
            {stream.sourceType === "KinesisStreamAsSource" && sourceKinesisName ? (
              <ConsoleLink href={dataStreamHref(sourceKinesisName)}>Kinesis: {sourceKinesisName}</ConsoleLink>
            ) : (
              "Direct PUT"
            )}
          </Field>
          <Field label="Destination S3 bucket">
            {stream.destinationBucketName ? (
              <ConsoleLink href={s3BucketHref(stream.destinationBucketName)}>s3://{stream.destinationBucketName}</ConsoleLink>
            ) : (
              "-"
            )}
          </Field>
          <Field label="Prefix">{stream.prefix || "(bucket root)"}</Field>
          <Field label="Compression">{stream.compressionFormat || "UNCOMPRESSED"}</Field>
          <Field label="Buffer hints">{`${stream.bufferSizeMBs} MiB / ${stream.bufferIntervalSeconds}s`}</Field>
          <Field label="Created">{formatDate(stream.createdAt)}</Field>
        </ColumnLayout>
      </Container>

      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "delivered",
            label: "Delivered S3 objects",
            content: (
              <DeliveredObjectsTab
                stream={stream}
                sourceKinesisName={sourceKinesisName}
                onTest={() => setTesting(true)}
              />
            ),
          },
          {
            id: "config",
            label: "Configuration",
            content: (
              <SpaceBetween size="l">
                <Container
                  header={
                    <Header
                      variant="h2"
                      actions={
                        <Button disabled={!active} onClick={() => setEditingDest(true)}>
                          Edit destination
                        </Button>
                      }
                    >
                      Amazon S3 destination &amp; processing
                    </Header>
                  }
                >
                  <ColumnLayout columns={3} variant="text-grid">
                    <Field label="S3 bucket">
                      {stream.destinationBucketName ? (
                        <ConsoleLink href={s3BucketHref(stream.destinationBucketName)}>
                          {stream.destinationBucketName}
                        </ConsoleLink>
                      ) : (
                        "-"
                      )}
                    </Field>
                    <Field label="S3 prefix">{stream.prefix || "-"}</Field>
                    <Field label="Error output prefix">{stream.errorOutputPrefix || "-"}</Field>
                    <Field label="Buffer size">{`${stream.bufferSizeMBs} MiB`}</Field>
                    <Field label="Buffer interval">{`${stream.bufferIntervalSeconds} seconds`}</Field>
                    <Field label="Compression">{stream.compressionFormat || "UNCOMPRESSED"}</Field>
                    <Field label="Lambda transformation">
                      {stream.processingEnabled && stream.lambdaProcessorArn ? (
                        <ConsoleLink href={lambdaFnHref(stream.lambdaProcessorArn)}>
                          {stream.lambdaProcessorArn.split(":function:")[1] || stream.lambdaProcessorArn}
                        </ConsoleLink>
                      ) : (
                        "Disabled"
                      )}
                    </Field>
                    <Field label="Version">{stream.versionId}</Field>
                    <Field label="Destination ID">{stream.destinationId || "-"}</Field>
                  </ColumnLayout>
                </Container>

                <ColumnLayout columns={2}>
                  <Container
                    header={
                      <Header
                        variant="h2"
                        actions={
                          stream.sourceType === "DirectPut" ? (
                            <Button disabled={!active} onClick={() => setEditingEnc(true)}>
                              Edit
                            </Button>
                          ) : undefined
                        }
                      >
                        Server-side encryption
                      </Header>
                    }
                  >
                    <ColumnLayout columns={2} variant="text-grid">
                      <Field label="Status">
                        <KinesisStatusIndicator status={stream.encryptionStatus} />
                      </Field>
                      <Field label="Key type">{stream.encryptionKeyType || "-"}</Field>
                    </ColumnLayout>
                  </Container>

                  <Container header={<Header variant="h2">Service access</Header>}>
                    <Field label="IAM role">
                      {stream.roleArn ? (
                        <ConsoleLink href={iamRoleHref(stream.roleArn)}>{stream.roleArn}</ConsoleLink>
                      ) : (
                        "-"
                      )}
                    </Field>
                  </Container>
                </ColumnLayout>
              </SpaceBetween>
            ),
          },
          {
            id: "monitoring",
            label: "Monitoring",
            content: <FirehoseMonitoringTab streamName={stream.name} />,
          },
          {
            id: "tags",
            label: `Tags (${stream.tags.length})`,
            content: (
              <KinesisTagsTab
                endpoint="/api/firehose/stream"
                streamName={stream.name}
                tags={stream.tags}
                onSaved={() => void mutate()}
              />
            ),
          },
        ]}
      />

      {testing && (
        <TestFirehoseModal
          streamName={stream.name}
          bucketName={stream.destinationBucketName}
          prefix={stream.prefix}
          onDismiss={() => setTesting(false)}
          onDone={() => {
            setTesting(false);
            void refreshKinesis();
          }}
        />
      )}

      {editingDest && (
        <EditDestinationModal
          stream={stream}
          onDismiss={() => setEditingDest(false)}
          onDone={() => {
            setEditingDest(false);
            void mutate();
          }}
        />
      )}

      {editingEnc && (
        <EditFirehoseEncryptionModal
          stream={stream}
          onDismiss={() => setEditingEnc(false)}
          onDone={() => {
            setEditingEnc(false);
            void mutate();
          }}
        />
      )}

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete Firehose stream ${stream.name}`}
          confirmLabel="Delete"
          confirmPhrase={stream.name}
          onDismiss={() => setDeleting(false)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/firehose/stream?name=${encodeURIComponent(stream.name)}`, { method: "DELETE" }),
              `Firehose stream ${stream.name} deleted.`,
              { successPath: "/firehose" },
            );
            if (res.ok) {
              await refreshKinesis();
              router.push("/firehose");
            }
          }}
        >
          <Box>
            Permanently delete Firehose stream <b>{stream.name}</b>? Objects already written to S3 are not deleted.
          </Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

function DeliveredObjectsTab(props: {
  stream: FirehoseDetails;
  sourceKinesisName: string;
  onTest: () => void;
}) {
  const router = useRouter();
  const bucket = props.stream.destinationBucketName ?? "";
  const prefix = props.stream.prefix ?? "";
  const { data, isLoading, mutate } = useApi<{ objects: DeliveredS3Object[] }>(
    bucket ? `/api/firehose/records?bucket=${encodeURIComponent(bucket)}&prefix=${encodeURIComponent(prefix)}` : null,
  );
  const objects = data?.objects ?? [];

  return (
    <Table
      items={objects}
      loading={isLoading}
      trackBy="key"
      header={
        <Header
          variant="h2"
          counter={`(${objects.length})`}
          description={
            bucket
              ? `Showing latest objects delivered to s3://${bucket}/${prefix} (flushed every ${props.stream.bufferIntervalSeconds}s or ${props.stream.bufferSizeMBs} MiB).`
              : undefined
          }
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh objects" onClick={() => mutate()} />
              {bucket && <Button onClick={() => router.push(s3BucketHref(bucket))}>Open bucket in S3</Button>}
              {props.stream.sourceType === "DirectPut" ? (
                <Button variant="primary" disabled={props.stream.status !== "ACTIVE"} onClick={props.onTest}>
                  Send test records
                </Button>
              ) : (
                props.sourceKinesisName && (
                  <Button variant="primary" onClick={() => router.push(dataStreamHref(props.sourceKinesisName))}>
                    Open source data stream
                  </Button>
                )
              )}
            </SpaceBetween>
          }
        >
          Delivered S3 objects
        </Header>
      }
      columnDefinitions={[
        {
          id: "key",
          header: "Object key",
          cell: (o) =>
            bucket ? <ConsoleLink href={s3ObjectHref(bucket, o.key)}>{o.key}</ConsoleLink> : o.key,
        },
        { id: "size", header: "Size", cell: (o) => formatBytes(o.size) },
        { id: "mod", header: "Last modified", cell: (o) => formatDate(o.lastModified) },
      ]}
      empty={
        <Box textAlign="center">
          No objects delivered under this prefix yet. Send test records and click Refresh after the buffer interval ({props.stream.bufferIntervalSeconds}s).
        </Box>
      }
    />
  );
}

function FirehoseMonitoringTab({ streamName }: { streamName: string }) {
  const [hours, setHours] = useState("1");
  const { data, isLoading, mutate } = useApi<Record<string, MetricSeries[]>>(
    `/api/kinesis/metrics?kind=firehose&name=${encodeURIComponent(streamName)}&hours=${hours}`,
  );
  const h = Number(hours);

  return (
    <SpaceBetween size="l">
      <Header
        variant="h2"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <SegmentedControl
              selectedId={hours}
              onChange={({ detail }) => setHours(detail.selectedId)}
              label="Time range"
              options={METRIC_RANGES}
            />
            <Button iconName="refresh" ariaLabel="Refresh metrics" onClick={() => mutate()} />
          </SpaceBetween>
        }
      >
        CloudWatch metrics (AWS/Firehose)
      </Header>

      <ColumnLayout columns={2}>
        <MetricChart title="Incoming records" unit="Count" series={data?.incomingRecords} hours={h} loading={isLoading} />
        <MetricChart title="Incoming bytes" unit="Bytes" series={data?.incomingBytes} hours={h} loading={isLoading} />
        <MetricChart title="Delivered to S3 (records)" unit="Count" series={data?.deliveredRecords} hours={h} loading={isLoading} />
        <MetricChart title="Delivered to S3 (bytes)" unit="Bytes" series={data?.deliveredBytes} hours={h} loading={isLoading} />
      </ColumnLayout>
    </SpaceBetween>
  );
}

function EditDestinationModal(props: { stream: FirehoseDetails; onDismiss: () => void; onDone: () => void }) {
  const { data: bucketsData } = useApi<{ buckets: { name: string }[] }>("/api/s3/buckets");
  const { data: lambdaData } = useApi<{ functions: { name: string; arn: string; runtime?: string }[] }>("/api/lambda/functions");

  const [bucketName, setBucketName] = useState(props.stream.destinationBucketName ?? "");
  const [prefix, setPrefix] = useState(props.stream.prefix ?? "");
  const [errorPrefix, setErrorPrefix] = useState(props.stream.errorOutputPrefix ?? "");
  const [bufferSizeMBs, setBufferSizeMBs] = useState(props.stream.bufferSizeMBs);
  const [bufferIntervalSeconds, setBufferIntervalSeconds] = useState(props.stream.bufferIntervalSeconds);
  const [compressionFormat, setCompressionFormat] = useState<FirehoseCompression>(
    (props.stream.compressionFormat as FirehoseCompression) || "UNCOMPRESSED",
  );
  const [enableLambda, setEnableLambda] = useState(props.stream.processingEnabled);
  const [lambdaArn, setLambdaArn] = useState(props.stream.lambdaProcessorArn ?? "");

  const buckets = bucketsData?.buckets ?? [];
  const functions = lambdaData?.functions ?? [];
  const problem =
    (!bucketName ? "Select a destination S3 bucket." : null) ||
    (enableLambda && !lambdaArn ? "Select a Lambda function." : null) ||
    firehoseBufferError(bufferSizeMBs, bufferIntervalSeconds);

  return (
    <FormModal
      title={`Edit destination: ${props.stream.name}`}
      submitLabel="Save changes"
      size="large"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/firehose/stream", {
              method: "PATCH",
              body: JSON.stringify({
                name: props.stream.name,
                kind: "destination",
                bucketName,
                prefix,
                errorOutputPrefix: errorPrefix,
                bufferSizeMBs,
                bufferIntervalSeconds,
                compressionFormat,
                lambdaProcessorArn: enableLambda ? lambdaArn : null,
              }),
            }),
          "Destination settings updated.",
          { inlineError: true },
        );
        if (res.ok) {
          await refreshKinesis();
          props.onDone();
        }
        return res;
      }}
    >
      <FormField label="S3 bucket">
        <Select
          selectedOption={bucketName ? { value: bucketName, label: bucketName } : null}
          options={buckets.map((b) => ({ value: b.name, label: b.name }))}
          onChange={({ detail }) => setBucketName(detail.selectedOption.value ?? "")}
        />
      </FormField>
      <ColumnLayout columns={2}>
        <FormField label="S3 prefix">
          <Input value={prefix} onChange={({ detail }) => setPrefix(detail.value)} />
        </FormField>
        <FormField label="Error output prefix">
          <Input value={errorPrefix} onChange={({ detail }) => setErrorPrefix(detail.value)} />
        </FormField>
      </ColumnLayout>
      <ColumnLayout columns={3}>
        <FormField label="Buffer size (MiB)">
          <Input type="number" value={String(bufferSizeMBs)} onChange={({ detail }) => setBufferSizeMBs(Number(detail.value))} />
        </FormField>
        <FormField label="Buffer interval (seconds)">
          <Input
            type="number"
            value={String(bufferIntervalSeconds)}
            onChange={({ detail }) => setBufferIntervalSeconds(Number(detail.value))}
          />
        </FormField>
        <FormField label="Compression">
          <Select
            selectedOption={{ value: compressionFormat, label: compressionFormat }}
            options={FIREHOSE_COMPRESSIONS.map((c) => ({ value: c, label: c }))}
            onChange={({ detail }) => setCompressionFormat((detail.selectedOption.value as FirehoseCompression) ?? "UNCOMPRESSED")}
          />
        </FormField>
      </ColumnLayout>
      <Checkbox checked={enableLambda} onChange={({ detail }) => setEnableLambda(detail.checked)}>
        Transform records with AWS Lambda
      </Checkbox>
      {enableLambda && (
        <FormField label="Lambda function">
          <Select
            selectedOption={
              functions.find((f) => f.arn === lambdaArn)
                ? { value: lambdaArn, label: functions.find((f) => f.arn === lambdaArn)!.name }
                : lambdaArn
                  ? { value: lambdaArn, label: lambdaArn }
                  : null
            }
            options={functions.map((f) => ({ value: f.arn, label: f.name, description: f.runtime || f.arn }))}
            onChange={({ detail }) => setLambdaArn(detail.selectedOption.value ?? "")}
          />
        </FormField>
      )}
    </FormModal>
  );
}

function EditFirehoseEncryptionModal(props: { stream: FirehoseDetails; onDismiss: () => void; onDone: () => void }) {
  const { data: kmsData } = useApi<{ keys: { id: string; arn: string; alias?: string; description?: string }[] }>(
    "/api/dynamodb/resources?type=kms",
  );
  const [enabled, setEnabled] = useState(props.stream.encryptionStatus === "ENABLED");
  const [kmsKeyArn, setKmsKeyArn] = useState(props.stream.encryptionKeyArn ?? "");

  const keyOptions = [
    { value: "", label: "AWS owned key (default)" },
    ...(kmsData?.keys ?? []).map((k) => ({
      value: k.arn,
      label: k.alias || k.id,
      description: k.description || k.arn,
    })),
  ];

  return (
    <FormModal
      title="Edit server-side encryption"
      submitLabel="Save changes"
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/firehose/stream", {
              method: "PATCH",
              body: JSON.stringify({
                name: props.stream.name,
                kind: "encryption",
                enabled,
                kmsKeyArn: kmsKeyArn || undefined,
              }),
            }),
          enabled ? "Enabling Firehose encryption." : "Disabling Firehose encryption.",
          { inlineError: true },
        );
        if (res.ok) {
          await refreshKinesis();
          props.onDone();
        }
        return res;
      }}
    >
      <Checkbox checked={enabled} onChange={({ detail }) => setEnabled(detail.checked)}>
        Enable server-side encryption for Direct PUT records
      </Checkbox>
      {enabled && (
        <FormField label="Encryption key">
          <Select
            selectedOption={keyOptions.find((o) => o.value === kmsKeyArn) ?? keyOptions[0]}
            options={keyOptions}
            onChange={({ detail }) => setKmsKeyArn(detail.selectedOption.value ?? "")}
          />
        </FormField>
      )}
    </FormModal>
  );
}
