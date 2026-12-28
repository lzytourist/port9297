import "server-only";
import { GetMetricDataCommand, type MetricDataQuery } from "@aws-sdk/client-cloudwatch";
import {
  AddTagsToStreamCommand,
  CreateStreamCommand,
  DecreaseStreamRetentionPeriodCommand,
  DeleteResourcePolicyCommand,
  DeleteStreamCommand,
  DeregisterStreamConsumerCommand,
  DescribeStreamSummaryCommand,
  DisableEnhancedMonitoringCommand,
  EnableEnhancedMonitoringCommand,
  GetRecordsCommand,
  GetResourcePolicyCommand,
  GetShardIteratorCommand,
  IncreaseStreamRetentionPeriodCommand,
  ListShardsCommand,
  ListStreamConsumersCommand,
  ListStreamsCommand,
  ListTagsForStreamCommand,
  PutRecordCommand,
  PutRecordsCommand,
  PutResourcePolicyCommand,
  RegisterStreamConsumerCommand,
  RemoveTagsFromStreamCommand,
  StartStreamEncryptionCommand,
  StopStreamEncryptionCommand,
  UpdateShardCountCommand,
  UpdateStreamModeCommand,
  type KinesisClient,
  type MetricsName,
  type StreamDescriptionSummary,
  type StreamSummary,
} from "@aws-sdk/client-kinesis";
import {
  type DataStreamDetails,
  type DataStreamSummary,
  type GetStreamRecordsResult,
  type ShardInfo,
  type ShardIteratorMode,
  type StreamConsumerInfo,
  type StreamMode,
  type StreamRecordView,
  type TagPair,
} from "@/lib/kinesis";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { MetricSeries } from "@/server/services/dynamodb-extras";
import type { Target } from "@/server/services/s3";

const kinesis = (t: Target): Promise<KinesisClient> => getClient("kinesis", t.port, t.region);
const iso = (d?: Date) => d?.toISOString();

function toSummaryFromDescription(d: StreamDescriptionSummary): DataStreamSummary {
  return {
    name: d.StreamName ?? "",
    arn: d.StreamARN ?? "",
    status: d.StreamStatus ?? "UNKNOWN",
    mode: d.StreamModeDetails?.StreamMode === "ON_DEMAND" ? "ON_DEMAND" : "PROVISIONED",
    openShardCount: d.OpenShardCount,
    retentionHours: d.RetentionPeriodHours,
    encryptionType: d.EncryptionType === "KMS" ? "KMS" : "NONE",
    kmsKeyId: d.KeyId,
    consumerCount: d.ConsumerCount ?? 0,
    createdAt: iso(d.StreamCreationTimestamp),
  };
}

function toSummaryFromListItem(s: StreamSummary): DataStreamSummary {
  return {
    name: s.StreamName ?? "",
    arn: s.StreamARN ?? "",
    status: s.StreamStatus ?? "UNKNOWN",
    mode: s.StreamModeDetails?.StreamMode === "ON_DEMAND" ? "ON_DEMAND" : "PROVISIONED",
    createdAt: iso(s.StreamCreationTimestamp),
  };
}

async function listAllStreamSummaries(client: KinesisClient): Promise<StreamSummary[]> {
  const out: StreamSummary[] = [];
  let nextToken: string | undefined;
  let lastName: string | undefined;
  for (;;) {
    const res = await client.send(
      new ListStreamsCommand({
        Limit: 100,
        ...(nextToken ? { NextToken: nextToken } : lastName ? { ExclusiveStartStreamName: lastName } : {}),
      }),
    );
    if (res.StreamSummaries?.length) {
      out.push(...res.StreamSummaries);
    } else if (res.StreamNames?.length) {
      out.push(...res.StreamNames.map((StreamName) => ({ StreamName, StreamARN: "", StreamStatus: "ACTIVE" as const })));
    }
    if (!res.HasMoreStreams) break;
    if (res.NextToken) {
      nextToken = res.NextToken;
    } else if (res.StreamNames?.length) {
      lastName = res.StreamNames.at(-1);
    } else {
      break;
    }
  }
  return out;
}

async function listAllShards(client: KinesisClient, streamName: string): Promise<ShardInfo[]> {
  const shards: ShardInfo[] = [];
  let nextToken: string | undefined;
  do {
    const res = await client.send(
      new ListShardsCommand(nextToken ? { NextToken: nextToken } : { StreamName: streamName }),
    );
    for (const s of res.Shards ?? []) {
      shards.push({
        shardId: s.ShardId ?? "",
        parentShardId: s.ParentShardId,
        adjacentParentShardId: s.AdjacentParentShardId,
        startingHashKey: s.HashKeyRange?.StartingHashKey ?? "",
        endingHashKey: s.HashKeyRange?.EndingHashKey ?? "",
        startingSequenceNumber: s.SequenceNumberRange?.StartingSequenceNumber ?? "",
        endingSequenceNumber: s.SequenceNumberRange?.EndingSequenceNumber,
        closed: Boolean(s.SequenceNumberRange?.EndingSequenceNumber),
      });
    }
    nextToken = res.NextToken;
  } while (nextToken);
  return shards;
}

async function listAllConsumers(client: KinesisClient, streamArn: string): Promise<StreamConsumerInfo[]> {
  const consumers: StreamConsumerInfo[] = [];
  let nextToken: string | undefined;
  do {
    const res = await client.send(new ListStreamConsumersCommand({ StreamARN: streamArn, NextToken: nextToken }));
    for (const c of res.Consumers ?? []) {
      consumers.push({
        name: c.ConsumerName ?? "",
        arn: c.ConsumerARN ?? "",
        status: c.ConsumerStatus ?? "UNKNOWN",
        createdAt: iso(c.ConsumerCreationTimestamp),
      });
    }
    nextToken = res.NextToken;
  } while (nextToken);
  return consumers.sort((a, b) => a.name.localeCompare(b.name));
}

async function listAllTags(client: KinesisClient, streamName: string): Promise<TagPair[]> {
  const tags: TagPair[] = [];
  let startKey: string | undefined;
  for (;;) {
    const res = await client.send(
      new ListTagsForStreamCommand({ StreamName: streamName, ...(startKey ? { ExclusiveStartTagKey: startKey } : {}) }),
    );
    for (const t of res.Tags ?? []) {
      if (t.Key) tags.push({ key: t.Key, value: t.Value ?? "" });
    }
    if (!res.HasMoreTags || !res.Tags?.length) break;
    startKey = res.Tags.at(-1)?.Key;
  }
  return tags.sort((a, b) => a.key.localeCompare(b.key));
}

export async function countDataStreams(t: Target): Promise<number> {
  const client = await kinesis(t);
  return (await listAllStreamSummaries(client)).length;
}

export async function listDataStreams(t: Target): Promise<DataStreamSummary[]> {
  const client = await kinesis(t);
  const raw = await listAllStreamSummaries(client);
  const enriched = await Promise.all(
    raw.map(async (item) => {
      if (!item.StreamName) return toSummaryFromListItem(item);
      try {
        const res = await client.send(new DescribeStreamSummaryCommand({ StreamName: item.StreamName }));
        return res.StreamDescriptionSummary ? toSummaryFromDescription(res.StreamDescriptionSummary) : toSummaryFromListItem(item);
      } catch {
        return toSummaryFromListItem(item);
      }
    }),
  );
  return enriched.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getDataStream(t: Target, name: string): Promise<DataStreamDetails> {
  const client = await kinesis(t);
  let desc: StreamDescriptionSummary | undefined;
  try {
    const res = await client.send(new DescribeStreamSummaryCommand({ StreamName: name }));
    desc = res.StreamDescriptionSummary;
  } catch (err) {
    if ((err as { name?: string }).name === "ResourceNotFoundException") {
      throw new HttpError(404, "ResourceNotFoundException", `Data stream '${name}' not found.`);
    }
    throw err;
  }
  if (!desc) throw new HttpError(404, "ResourceNotFoundException", `Data stream '${name}' not found.`);

  const summary = toSummaryFromDescription(desc);
  const enhancedMetrics = (desc.EnhancedMonitoring ?? []).flatMap((m) => m.ShardLevelMetrics ?? []);

  // While CREATING or DELETING, aws-emulator rejects ListShards, ListStreamConsumers, and GetResourcePolicy.
  const [shards, consumers, policyRes, tags] = await Promise.all([
    listAllShards(client, name).catch(() => []),
    summary.arn ? listAllConsumers(client, summary.arn).catch(() => []) : Promise.resolve([]),
    summary.arn ? client.send(new GetResourcePolicyCommand({ ResourceARN: summary.arn })).catch(() => ({ Policy: undefined })) : Promise.resolve({ Policy: undefined }),
    listAllTags(client, name).catch(() => []),
  ]);

  const rawPolicy = policyRes.Policy?.trim() ?? "";
  const resourcePolicy = rawPolicy && rawPolicy !== "{}" ? rawPolicy : null;

  return {
    ...summary,
    shards,
    enhancedMetrics,
    consumers,
    resourcePolicy,
    tags,
  };
}

export async function createDataStream(
  t: Target,
  input: { name: string; mode: StreamMode; shardCount?: number; tags: TagPair[] },
) {
  const client = await kinesis(t);
  await client.send(
    new CreateStreamCommand({
      StreamName: input.name,
      StreamModeDetails: { StreamMode: input.mode },
      ...(input.mode === "PROVISIONED" ? { ShardCount: input.shardCount ?? 1 } : {}),
      ...(input.tags.length ? { Tags: Object.fromEntries(input.tags.map((x) => [x.key, x.value])) } : {}),
    }),
  );
  return { name: input.name };
}

export async function deleteDataStream(t: Target, name: string) {
  const client = await kinesis(t);
  await client.send(new DeleteStreamCommand({ StreamName: name, EnforceConsumerDeletion: true }));
}

export async function putStreamRecords(
  t: Target,
  input: { streamName: string; records: { partitionKey: string; data: string; isBase64?: boolean }[] },
) {
  const client = await kinesis(t);
  const encode = (r: { data: string; isBase64?: boolean }) =>
    r.isBase64 ? new Uint8Array(Buffer.from(r.data, "base64")) : new TextEncoder().encode(r.data);

  if (input.records.length === 1) {
    const rec = input.records[0];
    const res = await client.send(
      new PutRecordCommand({
        StreamName: input.streamName,
        PartitionKey: rec.partitionKey,
        Data: encode(rec),
      }),
    );
    return {
      failedCount: 0,
      results: [{ shardId: res.ShardId ?? "", sequenceNumber: res.SequenceNumber ?? "" }],
    };
  }

  const res = await client.send(
    new PutRecordsCommand({
      StreamName: input.streamName,
      Records: input.records.map((r) => ({ PartitionKey: r.partitionKey, Data: encode(r) })),
    }),
  );
  return {
    failedCount: res.FailedRecordCount ?? 0,
    results: (res.Records ?? []).map((r) => ({
      shardId: r.ShardId ?? "",
      sequenceNumber: r.SequenceNumber ?? "",
      errorCode: r.ErrorCode,
      errorMessage: r.ErrorMessage,
    })),
  };
}

function decodeRecordData(bytes: Uint8Array): { dataText: string; dataBase64: string; isBinary: boolean; byteLength: number } {
  const dataBase64 = Buffer.from(bytes).toString("base64");
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { dataText: text, dataBase64, isBinary: false, byteLength: bytes.byteLength };
  } catch {
    return { dataText: "(binary data)", dataBase64, isBinary: true, byteLength: bytes.byteLength };
  }
}

export async function getStreamRecords(
  t: Target,
  input: {
    streamName: string;
    shardId?: string;
    iteratorMode?: ShardIteratorMode;
    sequenceNumber?: string;
    timestamp?: string;
    shardIterator?: string;
    limit?: number;
  },
): Promise<GetStreamRecordsResult> {
  const client = await kinesis(t);
  const limit = Math.min(200, Math.max(1, input.limit ?? 25));
  let iterator = input.shardIterator?.trim();

  if (!iterator) {
    if (!input.shardId) {
      throw new HttpError(400, "ValidationException", "Select a shard to read records from.");
    }
    const mode: ShardIteratorMode = input.iteratorMode ?? "TRIM_HORIZON";
    const iterRes = await client.send(
      new GetShardIteratorCommand({
        StreamName: input.streamName,
        ShardId: input.shardId,
        ShardIteratorType: mode,
        ...(mode === "AT_SEQUENCE_NUMBER" || mode === "AFTER_SEQUENCE_NUMBER"
          ? { StartingSequenceNumber: input.sequenceNumber }
          : {}),
        ...(mode === "AT_TIMESTAMP" && input.timestamp ? { Timestamp: new Date(input.timestamp) } : {}),
      }),
    );
    iterator = iterRes.ShardIterator;
  }

  if (!iterator) {
    return { records: [], nextShardIterator: null, millisBehindLatest: 0 };
  }

  const res = await client.send(new GetRecordsCommand({ ShardIterator: iterator, Limit: limit }));
  const records: StreamRecordView[] = (res.Records ?? []).map((r) => {
    const decoded = decodeRecordData(r.Data ?? new Uint8Array());
    return {
      sequenceNumber: r.SequenceNumber ?? "",
      partitionKey: r.PartitionKey ?? "",
      arrivalTimestamp: iso(r.ApproximateArrivalTimestamp),
      ...decoded,
    };
  });

  return {
    records,
    nextShardIterator: res.NextShardIterator ?? null,
    millisBehindLatest: res.MillisBehindLatest ?? 0,
  };
}

export type UpdateDataStreamInput =
  | { name: string; kind: "mode"; mode: StreamMode }
  | { name: string; kind: "shards"; shardCount: number }
  | { name: string; kind: "retention"; retentionHours: number }
  | { name: string; kind: "encryption"; enabled: boolean; kmsKeyId?: string }
  | { name: string; kind: "monitoring"; metrics: string[] }
  | { name: string; kind: "policy"; policy: string }
  | { name: string; kind: "tags"; tags: TagPair[] };

export async function updateDataStream(t: Target, input: UpdateDataStreamInput) {
  const client = await kinesis(t);

  if (input.kind === "mode") {
    const desc = (await client.send(new DescribeStreamSummaryCommand({ StreamName: input.name }))).StreamDescriptionSummary;
    if (!desc?.StreamARN) throw new HttpError(404, "ResourceNotFoundException", `Data stream '${input.name}' not found.`);
    await client.send(
      new UpdateStreamModeCommand({ StreamARN: desc.StreamARN, StreamModeDetails: { StreamMode: input.mode } }),
    );
    return;
  }

  if (input.kind === "shards") {
    await client.send(
      new UpdateShardCountCommand({
        StreamName: input.name,
        TargetShardCount: input.shardCount,
        ScalingType: "UNIFORM_SCALING",
      }),
    );
    return;
  }

  if (input.kind === "retention") {
    const desc = (await client.send(new DescribeStreamSummaryCommand({ StreamName: input.name }))).StreamDescriptionSummary;
    const current = desc?.RetentionPeriodHours ?? 24;
    if (input.retentionHours > current) {
      await client.send(
        new IncreaseStreamRetentionPeriodCommand({ StreamName: input.name, RetentionPeriodHours: input.retentionHours }),
      );
    } else if (input.retentionHours < current) {
      await client.send(
        new DecreaseStreamRetentionPeriodCommand({ StreamName: input.name, RetentionPeriodHours: input.retentionHours }),
      );
    }
    return;
  }

  if (input.kind === "encryption") {
    if (input.enabled) {
      await client.send(
        new StartStreamEncryptionCommand({
          StreamName: input.name,
          EncryptionType: "KMS",
          KeyId: input.kmsKeyId?.trim() || "alias/aws/kinesis",
        }),
      );
    } else {
      const desc = (await client.send(new DescribeStreamSummaryCommand({ StreamName: input.name }))).StreamDescriptionSummary;
      await client.send(
        new StopStreamEncryptionCommand({
          StreamName: input.name,
          EncryptionType: "KMS",
          KeyId: desc?.KeyId || "alias/aws/kinesis",
        }),
      );
    }
    return;
  }

  if (input.kind === "monitoring") {
    const desc = (await client.send(new DescribeStreamSummaryCommand({ StreamName: input.name }))).StreamDescriptionSummary;
    const current = new Set((desc?.EnhancedMonitoring ?? []).flatMap((m) => m.ShardLevelMetrics ?? []));
    const desired = new Set(input.metrics);
    const toEnable = [...desired].filter((m) => !current.has(m as MetricsName)) as MetricsName[];
    const toDisable = [...current].filter((m) => !desired.has(m)) as MetricsName[];
    if (toEnable.length) {
      await client.send(new EnableEnhancedMonitoringCommand({ StreamName: input.name, ShardLevelMetrics: toEnable }));
    }
    if (toDisable.length) {
      await client.send(new DisableEnhancedMonitoringCommand({ StreamName: input.name, ShardLevelMetrics: toDisable }));
    }
    return;
  }

  if (input.kind === "policy") {
    const desc = (await client.send(new DescribeStreamSummaryCommand({ StreamName: input.name }))).StreamDescriptionSummary;
    if (!desc?.StreamARN) throw new HttpError(404, "ResourceNotFoundException", `Data stream '${input.name}' not found.`);
    if (input.policy.trim()) {
      await client.send(new PutResourcePolicyCommand({ ResourceARN: desc.StreamARN, Policy: input.policy.trim() }));
    } else {
      await client.send(new DeleteResourcePolicyCommand({ ResourceARN: desc.StreamARN }));
    }
    return;
  }

  if (input.kind === "tags") {
    const current = await listAllTags(client, input.name);
    const nextKeys = new Set(input.tags.map((x) => x.key));
    const removed = current.map((x) => x.key).filter((k) => !nextKeys.has(k));
    if (removed.length) {
      await client.send(new RemoveTagsFromStreamCommand({ StreamName: input.name, TagKeys: removed }));
    }
    if (input.tags.length) {
      await client.send(
        new AddTagsToStreamCommand({
          StreamName: input.name,
          Tags: Object.fromEntries(input.tags.map((x) => [x.key, x.value])),
        }),
      );
    }
  }
}

export async function registerConsumer(t: Target, input: { streamName: string; consumerName: string }) {
  const client = await kinesis(t);
  const desc = (await client.send(new DescribeStreamSummaryCommand({ StreamName: input.streamName }))).StreamDescriptionSummary;
  if (!desc?.StreamARN) throw new HttpError(404, "ResourceNotFoundException", `Data stream '${input.streamName}' not found.`);
  const res = await client.send(
    new RegisterStreamConsumerCommand({ StreamARN: desc.StreamARN, ConsumerName: input.consumerName }),
  );
  return {
    name: res.Consumer?.ConsumerName ?? input.consumerName,
    arn: res.Consumer?.ConsumerARN ?? "",
    status: res.Consumer?.ConsumerStatus ?? "CREATING",
  };
}

export async function deregisterConsumer(t: Target, input: { consumerArn: string }) {
  const client = await kinesis(t);
  await client.send(new DeregisterStreamConsumerCommand({ ConsumerARN: input.consumerArn }));
}

export async function getKinesisMetrics(t: Target, input: { streamName: string; hours: number }) {
  const cw = await getClient("cloudwatch", t.port, t.region);
  const end = new Date();
  const start = new Date(end.getTime() - input.hours * 3600_000);
  const period = input.hours <= 3 ? 60 : input.hours <= 24 ? 300 : 3600;
  const dim = [{ Name: "StreamName", Value: input.streamName }];

  const defs = [
    { group: "incomingRecords", id: "ir", metric: "IncomingRecords", stat: "Sum", label: "Incoming records" },
    { group: "incomingBytes", id: "ib", metric: "IncomingBytes", stat: "Sum", label: "Incoming bytes" },
    { group: "outgoingRecords", id: "or", metric: "GetRecords.Records", stat: "Sum", label: "GetRecords (records)" },
    { group: "iteratorAge", id: "ia", metric: "GetRecords.IteratorAgeMilliseconds", stat: "Maximum", label: "Iterator age (ms)" },
  ] as const;

  const queries: MetricDataQuery[] = defs.map((d) => ({
    Id: d.id,
    MetricStat: { Metric: { Namespace: "AWS/Kinesis", MetricName: d.metric, Dimensions: dim }, Period: period, Stat: d.stat },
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
