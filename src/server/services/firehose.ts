import "server-only";
import { GetMetricDataCommand, type MetricDataQuery } from "@aws-sdk/client-cloudwatch";
import {
  CreateDeliveryStreamCommand,
  DeleteDeliveryStreamCommand,
  DescribeDeliveryStreamCommand,
  ListDeliveryStreamsCommand,
  ListTagsForDeliveryStreamCommand,
  PutRecordBatchCommand,
  PutRecordCommand,
  StartDeliveryStreamEncryptionCommand,
  StopDeliveryStreamEncryptionCommand,
  TagDeliveryStreamCommand,
  UntagDeliveryStreamCommand,
  UpdateDestinationCommand,
  type CompressionFormat,
  type DeliveryStreamDescription,
  type FirehoseClient,
} from "@aws-sdk/client-firehose";
import { CreateRoleCommand, GetRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { ListObjectsV2Command } from "@aws-sdk/client-s3";
import {
  bucketNameFromArn,
  type DeliveredS3Object,
  type FirehoseCompression,
  type FirehoseDetails,
  type FirehoseSourceType,
  type FirehoseSummary,
  type TagPair,
} from "@/lib/kinesis";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { MetricSeries } from "@/server/services/dynamodb-extras";
import type { Target } from "@/server/services/s3";

const firehose = (t: Target): Promise<FirehoseClient> => getClient("firehose", t.port, t.region);
const iso = (d?: Date) => d?.toISOString();

const DEFAULT_FIREHOSE_ROLE = "Port9297FirehoseServiceRole";

/**
 * Ensures a Firehose IAM service role exists with permissions to read Kinesis streams,
 * invoke Lambda transformation functions, and deliver objects to S3.
 */
export async function ensureFirehoseServiceRole(t: Target, roleName = DEFAULT_FIREHOSE_ROLE): Promise<string> {
  const iam = await getClient("iam", t.port, t.region);
  let arn = "";
  try {
    const existing = await iam.send(new GetRoleCommand({ RoleName: roleName }));
    arn = existing.Role?.Arn ?? "";
  } catch {
    const created = await iam.send(
      new CreateRoleCommand({
        RoleName: roleName,
        Description: "Service role created by Port9297 for Amazon Data Firehose delivery streams.",
        AssumeRolePolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: [
            {
              Effect: "Allow",
              Principal: { Service: "firehose.amazonaws.com" },
              Action: "sts:AssumeRole",
            },
          ],
        }),
      }),
    );
    arn = created.Role?.Arn ?? "";
  }

  await iam.send(
    new PutRolePolicyCommand({
      RoleName: roleName,
      PolicyName: "Port9297FirehoseDeliveryAccess",
      PolicyDocument: JSON.stringify({
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Action: [
              "s3:*",
              "kinesis:*",
              "lambda:InvokeFunction",
              "lambda:GetFunctionConfiguration",
              "logs:*",
              "kms:*",
            ],
            Resource: "*",
          },
        ],
      }),
    }),
  );

  return arn;
}

function toFirehoseSummary(d: DeliveryStreamDescription): FirehoseSummary {
  const dest = d.Destinations?.[0];
  const s3d = dest?.ExtendedS3DestinationDescription ?? dest?.S3DestinationDescription;
  const bucketArn = s3d?.BucketARN;
  return {
    name: d.DeliveryStreamName ?? "",
    arn: d.DeliveryStreamARN ?? "",
    status: d.DeliveryStreamStatus ?? "UNKNOWN",
    sourceType: d.DeliveryStreamType === "KinesisStreamAsSource" ? "KinesisStreamAsSource" : "DirectPut",
    sourceKinesisStreamArn: d.Source?.KinesisStreamSourceDescription?.KinesisStreamARN,
    destinationBucketArn: bucketArn,
    destinationBucketName: bucketNameFromArn(bucketArn) || undefined,
    prefix: s3d?.Prefix,
    compressionFormat: s3d?.CompressionFormat ?? "UNCOMPRESSED",
    createdAt: iso(d.CreateTimestamp),
  };
}

function toFirehoseDetails(d: DeliveryStreamDescription, tags: TagPair[]): FirehoseDetails {
  const dest = d.Destinations?.[0];
  const ext = dest?.ExtendedS3DestinationDescription;
  const s3d = ext ?? dest?.S3DestinationDescription;
  const proc = ext?.ProcessingConfiguration;
  const lambdaProcessorArn = proc?.Processors?.find((p) => p.Type === "Lambda")?.Parameters?.find(
    (p) => p.ParameterName === "LambdaArn",
  )?.ParameterValue;

  return {
    ...toFirehoseSummary(d),
    versionId: d.VersionId ?? "1",
    destinationId: dest?.DestinationId ?? "",
    roleArn: s3d?.RoleARN,
    sourceRoleArn: d.Source?.KinesisStreamSourceDescription?.RoleARN,
    errorOutputPrefix: s3d?.ErrorOutputPrefix,
    bufferSizeMBs: s3d?.BufferingHints?.SizeInMBs ?? 5,
    bufferIntervalSeconds: s3d?.BufferingHints?.IntervalInSeconds ?? 300,
    encryptionStatus: d.DeliveryStreamEncryptionConfiguration?.Status ?? "DISABLED",
    encryptionKeyType: d.DeliveryStreamEncryptionConfiguration?.KeyType,
    encryptionKeyArn: d.DeliveryStreamEncryptionConfiguration?.KeyARN,
    lambdaProcessorArn: proc?.Enabled ? lambdaProcessorArn : undefined,
    processingEnabled: Boolean(proc?.Enabled && lambdaProcessorArn),
    tags,
  };
}

async function listAllNames(client: FirehoseClient): Promise<string[]> {
  const names: string[] = [];
  let start: string | undefined;
  for (;;) {
    const res = await client.send(
      new ListDeliveryStreamsCommand({ Limit: 100, ...(start ? { ExclusiveStartDeliveryStreamName: start } : {}) }),
    );
    const page = res.DeliveryStreamNames ?? [];
    names.push(...page);
    if (!res.HasMoreDeliveryStreams || !page.length) break;
    start = page.at(-1);
  }
  return names;
}

async function listAllFirehoseTags(client: FirehoseClient, name: string): Promise<TagPair[]> {
  const tags: TagPair[] = [];
  let startKey: string | undefined;
  for (;;) {
    const res = await client.send(
      new ListTagsForDeliveryStreamCommand({
        DeliveryStreamName: name,
        ...(startKey ? { ExclusiveStartTagKey: startKey } : {}),
      }),
    );
    for (const t of res.Tags ?? []) {
      if (t.Key) tags.push({ key: t.Key, value: t.Value ?? "" });
    }
    if (!res.HasMoreTags || !res.Tags?.length) break;
    startKey = res.Tags.at(-1)?.Key;
  }
  return tags.sort((a, b) => a.key.localeCompare(b.key));
}

export async function countFirehoseStreams(t: Target): Promise<number> {
  const client = await firehose(t);
  return (await listAllNames(client)).length;
}

export async function listFirehoseStreamsDetailed(t: Target): Promise<FirehoseSummary[]> {
  const client = await firehose(t);
  const names = await listAllNames(client);
  const items = await Promise.all(
    names.map(async (name): Promise<FirehoseSummary | null> => {
      try {
        const res = await client.send(new DescribeDeliveryStreamCommand({ DeliveryStreamName: name }));
        return res.DeliveryStreamDescription ? toFirehoseSummary(res.DeliveryStreamDescription) : null;
      } catch {
        return null;
      }
    }),
  );
  return items.filter((x): x is FirehoseSummary => x !== null).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getFirehoseStream(t: Target, name: string): Promise<FirehoseDetails> {
  const client = await firehose(t);
  let desc: DeliveryStreamDescription | undefined;
  try {
    const res = await client.send(new DescribeDeliveryStreamCommand({ DeliveryStreamName: name }));
    desc = res.DeliveryStreamDescription;
  } catch (err) {
    if ((err as { name?: string }).name === "ResourceNotFoundException") {
      throw new HttpError(404, "ResourceNotFoundException", `Firehose stream '${name}' not found.`);
    }
    throw err;
  }
  if (!desc) throw new HttpError(404, "ResourceNotFoundException", `Firehose stream '${name}' not found.`);

  const tags = await listAllFirehoseTags(client, name).catch(() => []);
  return toFirehoseDetails(desc, tags);
}

export async function listDeliveredObjects(
  t: Target,
  input: { bucketName: string; prefix?: string; maxKeys?: number },
): Promise<DeliveredS3Object[]> {
  const s3 = await getClient("s3", t.port, t.region);
  try {
    const res = await s3.send(
      new ListObjectsV2Command({
        Bucket: input.bucketName,
        ...(input.prefix ? { Prefix: input.prefix } : {}),
        MaxKeys: input.maxKeys ?? 30,
      }),
    );
    return (res.Contents ?? [])
      .filter((o) => Boolean(o.Key))
      .map((o) => ({
        key: o.Key!,
        size: o.Size ?? 0,
        lastModified: iso(o.LastModified),
      }))
      .sort((a, b) => (b.lastModified ?? "").localeCompare(a.lastModified ?? ""));
  } catch {
    return [];
  }
}

export interface CreateFirehoseInput {
  name: string;
  sourceType: FirehoseSourceType;
  sourceKinesisStreamArn?: string;
  bucketName: string;
  prefix?: string;
  errorOutputPrefix?: string;
  bufferSizeMBs: number;
  bufferIntervalSeconds: number;
  compressionFormat: FirehoseCompression;
  lambdaProcessorArn?: string;
  roleArn?: string;
  tags: TagPair[];
}

export async function createFirehoseStream(t: Target, input: CreateFirehoseInput) {
  const client = await firehose(t);
  const roleArn = !input.roleArn || input.roleArn === "auto" ? await ensureFirehoseServiceRole(t) : input.roleArn;

  const res = await client.send(
    new CreateDeliveryStreamCommand({
      DeliveryStreamName: input.name,
      DeliveryStreamType: input.sourceType,
      ...(input.sourceType === "KinesisStreamAsSource" && input.sourceKinesisStreamArn
        ? {
            KinesisStreamSourceConfiguration: {
              KinesisStreamARN: input.sourceKinesisStreamArn,
              RoleARN: roleArn,
            },
          }
        : {}),
      ExtendedS3DestinationConfiguration: {
        RoleARN: roleArn,
        BucketARN: `arn:aws:s3:::${input.bucketName}`,
        ...(input.prefix ? { Prefix: input.prefix } : {}),
        ...(input.errorOutputPrefix ? { ErrorOutputPrefix: input.errorOutputPrefix } : {}),
        BufferingHints: {
          SizeInMBs: input.bufferSizeMBs,
          IntervalInSeconds: input.bufferIntervalSeconds,
        },
        CompressionFormat: input.compressionFormat as CompressionFormat,
        ...(input.lambdaProcessorArn
          ? {
              ProcessingConfiguration: {
                Enabled: true,
                Processors: [
                  {
                    Type: "Lambda",
                    Parameters: [{ ParameterName: "LambdaArn", ParameterValue: input.lambdaProcessorArn }],
                  },
                ],
              },
            }
          : {}),
      },
      ...(input.tags.length ? { Tags: input.tags.map((x) => ({ Key: x.key, Value: x.value })) } : {}),
    }),
  );

  return { name: input.name, arn: res.DeliveryStreamARN ?? "" };
}

export async function putFirehoseRecords(
  t: Target,
  input: { name: string; records: string[]; appendNewline?: boolean },
) {
  const client = await firehose(t);
  const encode = (text: string) =>
    new TextEncoder().encode(input.appendNewline !== false && !text.endsWith("\n") ? `${text}\n` : text);

  if (input.records.length === 1) {
    const res = await client.send(
      new PutRecordCommand({
        DeliveryStreamName: input.name,
        Record: { Data: encode(input.records[0]) },
      }),
    );
    return { failedCount: 0, count: 1, recordIds: [res.RecordId ?? ""] };
  }

  const res = await client.send(
    new PutRecordBatchCommand({
      DeliveryStreamName: input.name,
      Records: input.records.map((r) => ({ Data: encode(r) })),
    }),
  );
  return {
    failedCount: res.FailedPutCount ?? 0,
    count: input.records.length,
    recordIds: (res.RequestResponses ?? []).map((r) => r.RecordId ?? "").filter(Boolean),
  };
}

export async function updateFirehoseDestination(
  t: Target,
  input: {
    name: string;
    bucketName?: string;
    prefix?: string;
    errorOutputPrefix?: string;
    bufferSizeMBs?: number;
    bufferIntervalSeconds?: number;
    compressionFormat?: FirehoseCompression;
    lambdaProcessorArn?: string | null;
  },
) {
  const client = await firehose(t);
  const current = (await client.send(new DescribeDeliveryStreamCommand({ DeliveryStreamName: input.name })))
    .DeliveryStreamDescription;
  if (!current?.Destinations?.[0]?.DestinationId || !current.VersionId) {
    throw new HttpError(404, "ResourceNotFoundException", `Firehose stream '${input.name}' not found.`);
  }

  await client.send(
    new UpdateDestinationCommand({
      DeliveryStreamName: input.name,
      CurrentDeliveryStreamVersionId: current.VersionId,
      DestinationId: current.Destinations[0].DestinationId,
      ExtendedS3DestinationUpdate: {
        ...(input.bucketName ? { BucketARN: `arn:aws:s3:::${input.bucketName}` } : {}),
        ...(input.prefix !== undefined ? { Prefix: input.prefix } : {}),
        ...(input.errorOutputPrefix !== undefined ? { ErrorOutputPrefix: input.errorOutputPrefix } : {}),
        ...(input.bufferSizeMBs !== undefined || input.bufferIntervalSeconds !== undefined
          ? {
              BufferingHints: {
                ...(input.bufferSizeMBs !== undefined ? { SizeInMBs: input.bufferSizeMBs } : {}),
                ...(input.bufferIntervalSeconds !== undefined ? { IntervalInSeconds: input.bufferIntervalSeconds } : {}),
              },
            }
          : {}),
        ...(input.compressionFormat ? { CompressionFormat: input.compressionFormat as CompressionFormat } : {}),
        ...(input.lambdaProcessorArn !== undefined
          ? {
              ProcessingConfiguration: input.lambdaProcessorArn
                ? {
                    Enabled: true,
                    Processors: [
                      {
                        Type: "Lambda",
                        Parameters: [{ ParameterName: "LambdaArn", ParameterValue: input.lambdaProcessorArn }],
                      },
                    ],
                  }
                : { Enabled: false, Processors: [] },
            }
          : {}),
      },
    }),
  );
}

export async function setFirehoseEncryption(
  t: Target,
  input: { name: string; enabled: boolean; kmsKeyArn?: string },
) {
  const client = await firehose(t);
  if (input.enabled) {
    await client.send(
      new StartDeliveryStreamEncryptionCommand({
        DeliveryStreamName: input.name,
        DeliveryStreamEncryptionConfigurationInput: input.kmsKeyArn
          ? { KeyType: "CUSTOMER_MANAGED_CMK", KeyARN: input.kmsKeyArn }
          : { KeyType: "AWS_OWNED_CMK" },
      }),
    );
  } else {
    await client.send(new StopDeliveryStreamEncryptionCommand({ DeliveryStreamName: input.name }));
  }
}

export async function updateFirehoseTags(t: Target, input: { name: string; tags: TagPair[] }) {
  const client = await firehose(t);
  const current = await listAllFirehoseTags(client, input.name);
  const nextKeys = new Set(input.tags.map((x) => x.key));
  const removed = current.map((x) => x.key).filter((k) => !nextKeys.has(k));
  if (removed.length) {
    await client.send(new UntagDeliveryStreamCommand({ DeliveryStreamName: input.name, TagKeys: removed }));
  }
  if (input.tags.length) {
    await client.send(
      new TagDeliveryStreamCommand({
        DeliveryStreamName: input.name,
        Tags: input.tags.map((x) => ({ Key: x.key, Value: x.value })),
      }),
    );
  }
}

export async function deleteFirehoseStream(t: Target, name: string) {
  const client = await firehose(t);
  await client.send(new DeleteDeliveryStreamCommand({ DeliveryStreamName: name, AllowForceDelete: true }));
}

export async function getFirehoseMetrics(t: Target, input: { name: string; hours: number }) {
  const cw = await getClient("cloudwatch", t.port, t.region);
  const end = new Date();
  const start = new Date(end.getTime() - input.hours * 3600_000);
  const period = input.hours <= 3 ? 60 : input.hours <= 24 ? 300 : 3600;
  const dim = [{ Name: "DeliveryStreamName", Value: input.name }];

  const defs = [
    { group: "incomingRecords", id: "ir", metric: "IncomingRecords", stat: "Sum", label: "Incoming records" },
    { group: "incomingBytes", id: "ib", metric: "IncomingBytes", stat: "Sum", label: "Incoming bytes" },
    { group: "deliveredRecords", id: "dr", metric: "DeliveryToS3.Records", stat: "Sum", label: "Delivered to S3 (records)" },
    { group: "deliveredBytes", id: "db", metric: "DeliveryToS3.Bytes", stat: "Sum", label: "Delivered to S3 (bytes)" },
  ] as const;

  const queries: MetricDataQuery[] = defs.map((d) => ({
    Id: d.id,
    MetricStat: { Metric: { Namespace: "AWS/Firehose", MetricName: d.metric, Dimensions: dim }, Period: period, Stat: d.stat },
  }));

  const res = await cw
    .send(new GetMetricDataCommand({ StartTime: start, EndTime: end, MetricDataQueries: queries }))
    .catch(() => ({ MetricDataResults: [] }));

  const out: Record<string, MetricSeries[]> = {};
  for (const d of defs) {
    const r = res.MetricDataResults?.find((x) => x.Id === d.id);
    const points = (r?.Timestamps ?? [])
      .map((ts, i) => ({ x: ts.toISOString(), y: r!.Values![i] }))
      .sort((a, b) => a.x.localeCompare(b.x));
    out[d.group] = points.length ? [{ id: d.id, label: d.label, points }] : [];
  }
  return out;
}
