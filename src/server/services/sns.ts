import "server-only";
import { AddPermissionCommand } from "@aws-sdk/client-lambda";
import {
  ConfirmSubscriptionCommand,
  CreateTopicCommand,
  DeleteTopicCommand,
  GetSubscriptionAttributesCommand,
  GetTopicAttributesCommand,
  ListSubscriptionsByTopicCommand,
  ListSubscriptionsCommand,
  ListTagsForResourceCommand,
  ListTopicsCommand,
  PublishCommand,
  SetSubscriptionAttributesCommand,
  SetTopicAttributesCommand,
  SubscribeCommand,
  TagResourceCommand,
  UnsubscribeCommand,
  UntagResourceCommand,
  type MessageAttributeValue,
  type SNSClient,
  type Subscription,
} from "@aws-sdk/client-sns";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { Target } from "@/server/services/s3";
import {
  topicNameOf,
  topicTypeOf,
  type PublishInput,
  type SubscriptionDetails,
  type SubscriptionForm,
  type SubscriptionSummary,
  type TopicDetails,
  type TopicSummary,
} from "@/lib/sns";

const sns = (t: Target): Promise<SNSClient> => getClient("sns", t.port, t.region);
const arnOf = (t: Target, name: string) => `arn:aws:sns:${t.region}:000000000000:${name}`;

// ---------- Topics ----------

export async function listTopics(t: Target): Promise<TopicSummary[]> {
  const client = await sns(t);
  const out: TopicSummary[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(new ListTopicsCommand({ NextToken: token }));
    for (const x of page.Topics ?? []) {
      const name = topicNameOf(x.TopicArn!);
      out.push({ name, arn: x.TopicArn!, type: topicTypeOf(name) });
    }
    token = page.NextToken;
  } while (token);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getTopic(t: Target, name: string): Promise<TopicDetails> {
  const client = await sns(t);
  const arn = arnOf(t, name);
  const [{ Attributes }, tags] = await Promise.all([
    client.send(new GetTopicAttributesCommand({ TopicArn: arn })),
    client.send(new ListTagsForResourceCommand({ ResourceArn: arn })),
  ]);
  return {
    name,
    arn,
    type: Attributes?.FifoTopic === "true" ? "fifo" : "standard",
    attributes: Attributes ?? {},
    tags: (tags.Tags ?? []).map((x) => ({ key: x.Key!, value: x.Value ?? "" })),
  };
}

export async function createTopic(t: Target, input: { name: string; attributes: Record<string, string>; tags: { key: string; value: string }[] }) {
  const r = await (await sns(t)).send(
    new CreateTopicCommand({
      Name: input.name,
      Attributes: input.attributes,
      Tags: input.tags.length ? input.tags.map((x) => ({ Key: x.key, Value: x.value })) : undefined,
    }),
  );
  return { arn: r.TopicArn };
}

/** How the service reports an attribute that was never set, so unchanged ones aren't sent again. */
const UNSET: Record<string, string> = { ArchivePolicy: "{}", TracingConfig: "PassThrough", ContentBasedDeduplication: "false", FifoThroughputScope: "Topic" };

const same = (key: string, current: string | undefined, next: string) => {
  const now = current ?? UNSET[key] ?? "";
  if (now === next) return true;
  if (key.endsWith("Policy")) {
    try {
      return JSON.stringify(JSON.parse(now || "null")) === JSON.stringify(JSON.parse(next || "null"));
    } catch {
      return false;
    }
  }
  return false;
};

/** Edit topic: sets each attribute that changed (SetTopicAttributes takes one at a time), then the tags. */
export async function updateTopic(t: Target, name: string, input: { attributes: Record<string, string>; tags: { key: string; value: string }[] }) {
  const client = await sns(t);
  const current = await getTopic(t, name);
  for (const [key, value] of Object.entries(input.attributes)) {
    if (same(key, current.attributes[key], value)) continue;
    await client.send(new SetTopicAttributesCommand({ TopicArn: current.arn, AttributeName: key, AttributeValue: value }));
  }
  const next = new Map(input.tags.map((x) => [x.key, x.value]));
  const removed = current.tags.filter((x) => !next.has(x.key)).map((x) => x.key);
  if (removed.length) await client.send(new UntagResourceCommand({ ResourceArn: current.arn, TagKeys: removed }));
  const changed = input.tags.filter((x) => current.tags.find((c) => c.key === x.key)?.value !== x.value || !current.tags.some((c) => c.key === x.key));
  if (changed.length) await client.send(new TagResourceCommand({ ResourceArn: current.arn, Tags: changed.map((x) => ({ Key: x.key, Value: x.value })) }));
}

export async function deleteTopic(t: Target, name: string) {
  await (await sns(t)).send(new DeleteTopicCommand({ TopicArn: arnOf(t, name) }));
}

export async function publish(t: Target, name: string, m: PublishInput) {
  const attributes: Record<string, MessageAttributeValue> = {};
  for (const a of m.attributes) {
    attributes[a.name] = a.type === "Binary" ? { DataType: "Binary", BinaryValue: Buffer.from(a.value, "base64") } : { DataType: a.type, StringValue: a.value };
  }
  const r = await (await sns(t)).send(
    new PublishCommand({
      TopicArn: arnOf(t, name),
      Message: m.body,
      MessageStructure: m.bodyMode === "custom" ? "json" : undefined,
      Subject: m.subject || undefined,
      MessageGroupId: m.groupId || undefined,
      MessageDeduplicationId: m.deduplicationId || undefined,
      MessageAttributes: m.attributes.length ? attributes : undefined,
    }),
  );
  return { messageId: r.MessageId, sequenceNumber: r.SequenceNumber };
}

// ---------- Subscriptions ----------

function summary(s: Subscription): SubscriptionSummary {
  const confirmed = !!s.SubscriptionArn?.startsWith("arn:");
  return {
    arn: s.SubscriptionArn ?? "PendingConfirmation",
    id: confirmed ? s.SubscriptionArn!.split(":").pop()! : "Pending confirmation",
    topicArn: s.TopicArn ?? "",
    protocol: s.Protocol ?? "",
    endpoint: s.Endpoint ?? "",
    status: confirmed ? "Confirmed" : "Pending confirmation",
  };
}

/** All subscriptions, or the topic's (`topicName`). */
export async function listSubscriptions(t: Target, topicName?: string): Promise<SubscriptionSummary[]> {
  const client = await sns(t);
  const out: Subscription[] = [];
  let token: string | undefined;
  do {
    const page = topicName
      ? await client.send(new ListSubscriptionsByTopicCommand({ TopicArn: arnOf(t, topicName), NextToken: token }))
      : await client.send(new ListSubscriptionsCommand({ NextToken: token }));
    out.push(...(page.Subscriptions ?? []));
    token = page.NextToken;
  } while (token);
  return out.map(summary);
}

export async function getSubscription(t: Target, arn: string): Promise<SubscriptionDetails> {
  const { Attributes: a = {} } = await (await sns(t)).send(new GetSubscriptionAttributesCommand({ SubscriptionArn: arn }));
  const pending = a.PendingConfirmation === "true";
  return {
    arn,
    id: arn.split(":").pop()!,
    topicArn: a.TopicArn ?? "",
    protocol: a.Protocol ?? "",
    endpoint: a.Endpoint ?? "",
    status: pending ? "Pending confirmation" : "Confirmed",
    attributes: a,
  };
}

/**
 * Create subscription. For a Lambda function it also adds a statement to the function's
 * resource-based policy that lets the topic invoke it: without one, Amazon SNS can't deliver.
 */
export async function createSubscription(t: Target, f: SubscriptionForm, attributes: Record<string, string>) {
  if (f.protocol === "lambda") {
    const lambda = await getClient("lambda", t.port, t.region);
    const topic = topicNameOf(f.topicArn).replace(/\.fifo$/, "");
    await lambda
      .send(
        new AddPermissionCommand({
          FunctionName: f.endpoint,
          StatementId: `sns-${t.region}-${topic}`.slice(0, 100),
          Action: "lambda:InvokeFunction",
          Principal: "sns.amazonaws.com",
          SourceArn: f.topicArn,
        }),
      )
      .catch((e: { name?: string }) => {
        if (e.name !== "ResourceConflictException") throw e;
      });
  }
  const r = await (await sns(t)).send(
    new SubscribeCommand({
      TopicArn: f.topicArn,
      Protocol: f.protocol,
      Endpoint: f.endpoint.trim(),
      Attributes: Object.keys(attributes).length ? attributes : undefined,
      ReturnSubscriptionArn: true,
    }),
  );
  return { arn: r.SubscriptionArn };
}

/** Edit subscription: sets each attribute that changed, the filter scope before the filter policy. */
export async function updateSubscription(t: Target, arn: string, attributes: Record<string, string>) {
  const client = await sns(t);
  const current = (await getSubscription(t, arn)).attributes;
  const order = ["RawMessageDelivery", "FilterPolicyScope", "FilterPolicy", "RedrivePolicy"];
  const keys = Object.keys(attributes).sort((a, b) => order.indexOf(a) - order.indexOf(b));
  for (const key of keys) {
    const value = attributes[key];
    const now = current[key] ?? (key === "RawMessageDelivery" ? "false" : key === "FilterPolicyScope" ? "MessageAttributes" : "");
    if (same(key, now, value)) continue;
    try {
      await client.send(new SetSubscriptionAttributesCommand({ SubscriptionArn: arn, AttributeName: key, AttributeValue: value }));
    } catch (e) {
      if (key === "RedrivePolicy" && value === "") {
        throw new HttpError(
          400,
          "NotSupportedByEmulator",
          "The emulator can't remove a subscription's redrive policy: it rejects an empty RedrivePolicy. Choose another dead-letter queue, or delete the subscription and create it again.",
        );
      }
      throw e;
    }
  }
}

export async function deleteSubscription(t: Target, arn: string) {
  await (await sns(t)).send(new UnsubscribeCommand({ SubscriptionArn: arn }));
}

/** Request confirmation: subscribing the same endpoint again sends a new confirmation message. */
export async function requestConfirmation(t: Target, s: { topicArn: string; protocol: string; endpoint: string }) {
  await (await sns(t)).send(new SubscribeCommand({ TopicArn: s.topicArn, Protocol: s.protocol, Endpoint: s.endpoint }));
}

export async function confirmSubscription(t: Target, topicArn: string, token: string) {
  const r = await (await sns(t)).send(new ConfirmSubscriptionCommand({ TopicArn: topicArn, Token: token }));
  return { arn: r.SubscriptionArn };
}
