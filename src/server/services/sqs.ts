import "server-only";
import { GetMetricDataCommand, type MetricDataQuery } from "@aws-sdk/client-cloudwatch";
import { CreateEventSourceMappingCommand, DeleteEventSourceMappingCommand, ListEventSourceMappingsCommand } from "@aws-sdk/client-lambda";
import { GetSubscriptionAttributesCommand, ListSubscriptionsCommand, SubscribeCommand, UnsubscribeCommand, type Subscription } from "@aws-sdk/client-sns";
import {
  CancelMessageMoveTaskCommand,
  CreateQueueCommand,
  DeleteMessageBatchCommand,
  DeleteQueueCommand,
  GetQueueAttributesCommand,
  GetQueueUrlCommand,
  ListDeadLetterSourceQueuesCommand,
  ListMessageMoveTasksCommand,
  ListQueuesCommand,
  ListQueueTagsCommand,
  PurgeQueueCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  SetQueueAttributesCommand,
  StartMessageMoveTaskCommand,
  TagQueueCommand,
  UntagQueueCommand,
  type SQSClient,
  type MessageAttributeValue,
} from "@aws-sdk/client-sqs";
import { getClient } from "@/server/aws/clients";
import type { MetricSeries } from "@/server/services/dynamodb-extras";
import type { Target } from "@/server/services/s3";
import {
  encryptionLabel,
  queueNameOf,
  type MoveTask,
  type QueueDetails,
  type QueueSubscription,
  type QueueSummary,
  type QueueTrigger,
  type ReceivedMessage,
  type SendInput,
} from "@/lib/sqs";

const sqs = (t: Target): Promise<SQSClient> => getClient("sqs", t.port, t.region);

const iso = (epochSeconds?: string) => (epochSeconds ? new Date(Number(epochSeconds) * 1000).toISOString() : undefined);

async function urlOf(t: Target, name: string): Promise<string> {
  return (await (await sqs(t)).send(new GetQueueUrlCommand({ QueueName: name }))).QueueUrl!;
}

function summary(name: string, url: string, a: Record<string, string>): QueueSummary {
  return {
    name,
    url,
    arn: a.QueueArn ?? "",
    type: a.FifoQueue === "true" ? "fifo" : "standard",
    createdAt: iso(a.CreatedTimestamp),
    available: Number(a.ApproximateNumberOfMessages ?? 0),
    inFlight: Number(a.ApproximateNumberOfMessagesNotVisible ?? 0),
    delayed: Number(a.ApproximateNumberOfMessagesDelayed ?? 0),
    encryption: encryptionLabel(a),
    contentBasedDeduplication: a.ContentBasedDeduplication === "true",
  };
}

// ---------- Queues ----------

export async function listQueues(t: Target, prefix?: string): Promise<QueueSummary[]> {
  const client = await sqs(t);
  const urls: string[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(new ListQueuesCommand({ QueueNamePrefix: prefix || undefined, MaxResults: 1000, NextToken: token }));
    urls.push(...(page.QueueUrls ?? []));
    token = page.NextToken;
  } while (token);
  const queues = await Promise.all(
    urls.map(async (url) => {
      try {
        const { Attributes } = await client.send(new GetQueueAttributesCommand({ QueueUrl: url, AttributeNames: ["All"] }));
        return summary(queueNameOf(url), url, Attributes ?? {});
      } catch {
        return null; // Deleted between the list and the read.
      }
    }),
  );
  return queues.filter((q): q is QueueSummary => q !== null).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getQueue(t: Target, name: string): Promise<QueueDetails> {
  const client = await sqs(t);
  const url = await urlOf(t, name);
  const [{ Attributes }, { Tags }, sources] = await Promise.all([
    client.send(new GetQueueAttributesCommand({ QueueUrl: url, AttributeNames: ["All"] })),
    client.send(new ListQueueTagsCommand({ QueueUrl: url })),
    client.send(new ListDeadLetterSourceQueuesCommand({ QueueUrl: url })),
  ]);
  const attributes = Attributes ?? {};
  return {
    ...summary(name, url, attributes),
    attributes,
    tags: Object.entries(Tags ?? {})
      .map(([key, value]) => ({ key, value }))
      .sort((a, b) => a.key.localeCompare(b.key)),
    deadLetterSources: (sources.queueUrls ?? []).map((u) => ({ name: queueNameOf(u), arn: (attributes.QueueArn ?? "").replace(/[^:]+$/, queueNameOf(u)) })),
  };
}

const tagRecord = (tags: { key: string; value: string }[]) => Object.fromEntries(tags.map((x) => [x.key, x.value]));

export async function createQueue(t: Target, input: { name: string; attributes: Record<string, string>; tags: { key: string; value: string }[] }) {
  const r = await (await sqs(t)).send(
    new CreateQueueCommand({ QueueName: input.name, Attributes: input.attributes, tags: input.tags.length ? tagRecord(input.tags) : undefined }),
  );
  return { url: r.QueueUrl! };
}

export async function updateQueue(t: Target, name: string, input: { attributes: Record<string, string>; tags: { key: string; value: string }[] }) {
  const client = await sqs(t);
  const url = await urlOf(t, name);
  await client.send(new SetQueueAttributesCommand({ QueueUrl: url, Attributes: input.attributes }));
  const { Tags } = await client.send(new ListQueueTagsCommand({ QueueUrl: url }));
  const removed = Object.keys(Tags ?? {}).filter((k) => !input.tags.some((x) => x.key === k));
  if (removed.length) await client.send(new UntagQueueCommand({ QueueUrl: url, TagKeys: removed }));
  if (input.tags.length) await client.send(new TagQueueCommand({ QueueUrl: url, Tags: tagRecord(input.tags) }));
}

export async function deleteQueue(t: Target, name: string) {
  await (await sqs(t)).send(new DeleteQueueCommand({ QueueUrl: await urlOf(t, name) }));
}

export async function purgeQueue(t: Target, name: string) {
  await (await sqs(t)).send(new PurgeQueueCommand({ QueueUrl: await urlOf(t, name) }));
}

// ---------- Messages ----------

export async function sendMessage(t: Target, name: string, m: SendInput) {
  const attributes: Record<string, MessageAttributeValue> = {};
  for (const a of m.attributes) {
    attributes[a.name] = a.type === "Binary" ? { DataType: "Binary", BinaryValue: Buffer.from(a.value, "base64") } : { DataType: a.type, StringValue: a.value };
  }
  const r = await (await sqs(t)).send(
    new SendMessageCommand({
      QueueUrl: await urlOf(t, name),
      MessageBody: m.body,
      DelaySeconds: m.groupId ? undefined : m.delaySeconds,
      MessageGroupId: m.groupId || undefined,
      MessageDeduplicationId: m.deduplicationId || undefined,
      MessageAttributes: m.attributes.length ? attributes : undefined,
    }),
  );
  return { id: r.MessageId!, md5: r.MD5OfMessageBody, sequenceNumber: r.SequenceNumber };
}

/**
 * "Poll for messages": receives for up to `seconds`, until `max` messages have arrived. As in
 * the console, received messages stay in the queue and are hidden for the visibility timeout.
 */
export async function pollMessages(t: Target, name: string, opts: { seconds: number; max: number }): Promise<ReceivedMessage[]> {
  const client = await sqs(t);
  const url = await urlOf(t, name);
  const deadline = Date.now() + opts.seconds * 1000;
  const found = new Map<string, ReceivedMessage>();
  while (found.size < opts.max) {
    const remaining = Math.ceil((deadline - Date.now()) / 1000);
    if (remaining <= 0) break;
    const r = await client.send(
      new ReceiveMessageCommand({
        QueueUrl: url,
        MaxNumberOfMessages: Math.min(10, opts.max - found.size),
        WaitTimeSeconds: Math.min(20, remaining),
        MessageSystemAttributeNames: ["All"],
        MessageAttributeNames: ["All"],
      }),
    );
    for (const m of r.Messages ?? []) {
      const a = m.Attributes ?? {};
      found.set(m.MessageId!, {
        id: m.MessageId!,
        receiptHandle: m.ReceiptHandle!,
        body: m.Body ?? "",
        md5: m.MD5OfBody ?? "",
        sentAt: a.SentTimestamp ? new Date(Number(a.SentTimestamp)).toISOString() : undefined,
        firstReceivedAt: a.ApproximateFirstReceiveTimestamp ? new Date(Number(a.ApproximateFirstReceiveTimestamp)).toISOString() : undefined,
        receiveCount: Number(a.ApproximateReceiveCount ?? 1),
        size: Buffer.byteLength(m.Body ?? ""),
        senderId: a.SenderId,
        groupId: a.MessageGroupId,
        deduplicationId: a.MessageDeduplicationId,
        sequenceNumber: a.SequenceNumber,
        attributes: Object.entries(m.MessageAttributes ?? {}).map(([n, v]) => ({
          name: n,
          type: v.DataType ?? "String",
          value: v.BinaryValue ? Buffer.from(v.BinaryValue).toString("base64") : (v.StringValue ?? ""),
        })),
      });
    }
  }
  return [...found.values()];
}

export async function deleteMessages(t: Target, name: string, receiptHandles: string[]) {
  const client = await sqs(t);
  const url = await urlOf(t, name);
  const failed: string[] = [];
  for (let i = 0; i < receiptHandles.length; i += 10) {
    const chunk = receiptHandles.slice(i, i + 10);
    const r = await client.send(new DeleteMessageBatchCommand({ QueueUrl: url, Entries: chunk.map((h, j) => ({ Id: String(i + j), ReceiptHandle: h })) }));
    failed.push(...(r.Failed ?? []).map((f) => f.Message ?? f.Code ?? "failed"));
  }
  return { failed };
}

// ---------- Dead-letter queue redrive ----------

export async function listMoveTasks(t: Target, sourceArn: string): Promise<MoveTask[]> {
  const r = await (await sqs(t)).send(new ListMessageMoveTasksCommand({ SourceArn: sourceArn, MaxResults: 10 }));
  return (r.Results ?? []).map((x) => ({
    taskHandle: x.TaskHandle,
    status: x.Status ?? "-",
    sourceArn: x.SourceArn ?? sourceArn,
    destinationArn: x.DestinationArn,
    maxPerSecond: x.MaxNumberOfMessagesPerSecond,
    moved: x.ApproximateNumberOfMessagesMoved ?? 0,
    toMove: x.ApproximateNumberOfMessagesToMove,
    failureReason: x.FailureReason,
    startedAt: x.StartedTimestamp ? new Date(x.StartedTimestamp).toISOString() : undefined,
  }));
}

export async function startMoveTask(t: Target, input: { sourceArn: string; destinationArn?: string; maxPerSecond?: number }) {
  const r = await (await sqs(t)).send(
    new StartMessageMoveTaskCommand({ SourceArn: input.sourceArn, DestinationArn: input.destinationArn, MaxNumberOfMessagesPerSecond: input.maxPerSecond }),
  );
  return { taskHandle: r.TaskHandle };
}

export async function cancelMoveTask(t: Target, taskHandle: string) {
  const r = await (await sqs(t)).send(new CancelMessageMoveTaskCommand({ TaskHandle: taskHandle }));
  return { moved: r.ApproximateNumberOfMessagesMoved ?? 0 };
}

// ---------- SNS subscriptions ----------

export async function listSubscriptions(t: Target, queueArn: string): Promise<QueueSubscription[]> {
  const sns = await getClient("sns", t.port, t.region);
  const all: Subscription[] = [];
  let token: string | undefined;
  do {
    const page = await sns.send(new ListSubscriptionsCommand({ NextToken: token }));
    all.push(...(page.Subscriptions ?? []));
    token = page.NextToken;
  } while (token);
  const mine = all.filter((s) => s.Protocol === "sqs" && s.Endpoint === queueArn && s.SubscriptionArn?.startsWith("arn:"));
  return Promise.all(
    mine.map(async (s) => {
      const attributes = await sns.send(new GetSubscriptionAttributesCommand({ SubscriptionArn: s.SubscriptionArn })).catch(() => null);
      return { arn: s.SubscriptionArn!, topicArn: s.TopicArn!, rawDelivery: attributes?.Attributes?.RawMessageDelivery === "true" };
    }),
  );
}

/**
 * "Subscribe to Amazon SNS topic": as the console does, also adds a statement to the queue's
 * access policy that lets the topic send messages to the queue (without it, SNS can't deliver).
 */
export async function subscribeToTopic(t: Target, queueName: string, topicArn: string) {
  const client = await sqs(t);
  const url = await urlOf(t, queueName);
  const { Attributes } = await client.send(new GetQueueAttributesCommand({ QueueUrl: url, AttributeNames: ["QueueArn", "Policy"] }));
  const queueArn = Attributes!.QueueArn!;
  const policy = Attributes?.Policy ? JSON.parse(Attributes.Policy) : { Version: "2012-10-17", Statement: [] };
  const sid = `topic-subscription-${topicArn}`;
  if (!policy.Statement.some((s: { Sid?: string }) => s.Sid === sid)) {
    policy.Statement.push({
      Sid: sid,
      Effect: "Allow",
      Principal: { AWS: "*" },
      Action: "SQS:SendMessage",
      Resource: queueArn,
      Condition: { ArnLike: { "aws:SourceArn": topicArn } },
    });
    await client.send(new SetQueueAttributesCommand({ QueueUrl: url, Attributes: { Policy: JSON.stringify(policy) } }));
  }
  const sns = await getClient("sns", t.port, t.region);
  const r = await sns.send(new SubscribeCommand({ TopicArn: topicArn, Protocol: "sqs", Endpoint: queueArn, ReturnSubscriptionArn: true }));
  return { arn: r.SubscriptionArn };
}

export async function unsubscribe(t: Target, subscriptionArn: string) {
  await (await getClient("sns", t.port, t.region)).send(new UnsubscribeCommand({ SubscriptionArn: subscriptionArn }));
}

// ---------- Lambda triggers ----------

export async function listTriggers(t: Target, queueArn: string): Promise<QueueTrigger[]> {
  const lambda = await getClient("lambda", t.port, t.region);
  const r = await lambda.send(new ListEventSourceMappingsCommand({ EventSourceArn: queueArn }));
  return (r.EventSourceMappings ?? []).map((m) => ({
    uuid: m.UUID!,
    functionArn: m.FunctionArn ?? "",
    state: m.State ?? "-",
    batchSize: m.BatchSize,
    lastModified: m.LastModified?.toISOString(),
  }));
}

export async function addTrigger(t: Target, queueArn: string, functionArn: string) {
  const lambda = await getClient("lambda", t.port, t.region);
  const r = await lambda.send(new CreateEventSourceMappingCommand({ FunctionName: functionArn, EventSourceArn: queueArn }));
  return { uuid: r.UUID };
}

export async function deleteTrigger(t: Target, uuid: string) {
  await (await getClient("lambda", t.port, t.region)).send(new DeleteEventSourceMappingCommand({ UUID: uuid }));
}

// ---------- Monitoring ----------

/** The console's Monitoring charts, in the order it shows them. */
export const QUEUE_METRICS = [
  { id: "ApproximateNumberOfMessagesVisible", title: "Approximate Number Of Messages Visible", stat: "Average", unit: "Count" },
  { id: "ApproximateAgeOfOldestMessage", title: "Approximate Age Of Oldest Message", stat: "Maximum", unit: "Seconds" },
  { id: "ApproximateNumberOfMessagesNotVisible", title: "Approximate Number Of Messages Not Visible", stat: "Average", unit: "Count" },
  { id: "ApproximateNumberOfMessagesDelayed", title: "Approximate Number Of Messages Delayed", stat: "Average", unit: "Count" },
  { id: "NumberOfMessagesSent", title: "Number Of Messages Sent", stat: "Sum", unit: "Count" },
  { id: "NumberOfMessagesReceived", title: "Number Of Messages Received", stat: "Sum", unit: "Count" },
  { id: "NumberOfMessagesDeleted", title: "Number Of Messages Deleted", stat: "Sum", unit: "Count" },
  { id: "NumberOfEmptyReceives", title: "Number Of Empty Receives", stat: "Sum", unit: "Count" },
  { id: "SentMessageSize", title: "Sent Message Size", stat: "Average", unit: "Bytes" },
] as const;

export async function queueMetrics(t: Target, name: string, hours: number): Promise<Record<string, MetricSeries[]>> {
  const cw = await getClient("cloudwatch", t.port, t.region);
  const period = hours <= 3 ? 60 : hours <= 24 ? 300 : 3600;
  const queries: MetricDataQuery[] = QUEUE_METRICS.map((m, i) => ({
    Id: `m${i}`,
    MetricStat: { Metric: { Namespace: "AWS/SQS", MetricName: m.id, Dimensions: [{ Name: "QueueName", Value: name }] }, Period: period, Stat: m.stat },
  }));
  const end = new Date();
  const start = new Date(end.getTime() - hours * 3600_000);
  const { MetricDataResults } = await cw.send(new GetMetricDataCommand({ StartTime: start, EndTime: end, MetricDataQueries: queries }));
  const out: Record<string, MetricSeries[]> = {};
  QUEUE_METRICS.forEach((m, i) => {
    const r = MetricDataResults?.find((x) => x.Id === `m${i}`);
    const points = (r?.Timestamps ?? []).map((ts, j) => ({ x: ts.toISOString(), y: r!.Values![j] })).sort((a, b) => a.x.localeCompare(b.x));
    out[m.id] = [{ id: m.id, label: m.title, points }];
  });
  return out;
}
