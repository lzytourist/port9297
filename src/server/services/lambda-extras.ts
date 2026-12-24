import "server-only";
import { DescribeTableCommand, ListTablesCommand } from "@aws-sdk/client-dynamodb";
import { ListEventBusesCommand } from "@aws-sdk/client-eventbridge";
import {
  CreateRegistryCommand,
  DescribeSchemaCommand,
  CreateSchemaCommand,
  UpdateSchemaCommand,
  type SchemasClient,
} from "@aws-sdk/client-schemas";
import { ListTopicsCommand } from "@aws-sdk/client-sns";
import { ListQueuesCommand } from "@aws-sdk/client-sqs";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { Target } from "@/server/services/s3";

/** A resource the Add trigger and Add destination pages can pick. */
export interface PickableResource {
  name: string;
  arn: string;
}

/** "https://host/000000000000/my-queue" → its ARN. */
const queueArn = (t: Target, url: string) => {
  const [account, name] = new URL(url).pathname.split("/").filter(Boolean);
  return `arn:aws:sqs:${t.region}:${account}:${name}`;
};

export async function listQueues(t: Target): Promise<PickableResource[]> {
  const sqs = await getClient("sqs", t.port, t.region);
  const r = await sqs.send(new ListQueuesCommand({ MaxResults: 1000 }));
  return (r.QueueUrls ?? []).map((url) => ({ name: url.split("/").pop()!, arn: queueArn(t, url) })).sort((a, b) => a.name.localeCompare(b.name));
}

/** Tables that have a stream, with the stream's ARN: the sources of DynamoDB triggers. */
export async function listTableStreams(t: Target): Promise<PickableResource[]> {
  const ddb = await getClient("dynamodb", t.port, t.region);
  const names: string[] = [];
  let start: string | undefined;
  do {
    const page = await ddb.send(new ListTablesCommand({ ExclusiveStartTableName: start }));
    names.push(...(page.TableNames ?? []));
    start = page.LastEvaluatedTableName;
  } while (start);
  const tables = await Promise.all(names.map((n) => ddb.send(new DescribeTableCommand({ TableName: n }))));
  return tables
    .filter((d) => d.Table?.LatestStreamArn && d.Table.StreamSpecification?.StreamEnabled)
    .map((d) => ({ name: d.Table!.TableName!, arn: d.Table!.LatestStreamArn! }));
}

export async function listTopics(t: Target): Promise<PickableResource[]> {
  const sns = await getClient("sns", t.port, t.region);
  const r = await sns.send(new ListTopicsCommand({}));
  return (r.Topics ?? []).map((x) => ({ name: x.TopicArn!.split(":").pop()!, arn: x.TopicArn! }));
}

export async function listEventBuses(t: Target): Promise<PickableResource[]> {
  const events = await getClient("events", t.port, t.region);
  const r = await events.send(new ListEventBusesCommand({}));
  return (r.EventBuses ?? []).map((b) => ({ name: b.Name!, arn: b.Arn! }));
}

// ---------- Shareable test events ----------

/**
 * The console keeps shareable test events in the EventBridge schema registry
 * "lambda-testevent-schemas", one schema per function named "_<function>-schema",
 * with each event as a named example.
 */
const REGISTRY = "lambda-testevent-schemas";
const schemaName = (fn: string) => `_${fn}-schema`;

interface SchemaDoc {
  openapi: string;
  info: { version: string; title: string };
  paths: Record<string, unknown>;
  components: { examples: Record<string, { value: unknown }> };
}

async function readSchema(client: SchemasClient, fn: string): Promise<SchemaDoc | null> {
  try {
    const r = await client.send(new DescribeSchemaCommand({ RegistryName: REGISTRY, SchemaName: schemaName(fn) }));
    return JSON.parse(r.Content ?? "null") as SchemaDoc;
  } catch (error) {
    if ((error as { name?: string }).name === "NotFoundException") return null;
    throw error;
  }
}

export async function listShareableEvents(t: Target, fn: string): Promise<{ name: string; event: unknown }[]> {
  const doc = await readSchema(await getClient("schemas", t.port, t.region), fn);
  return Object.entries(doc?.components.examples ?? {}).map(([name, e]) => ({ name, event: e.value }));
}

export async function saveShareableEvent(t: Target, fn: string, name: string, event: unknown | null) {
  const client = await getClient("schemas", t.port, t.region);
  const doc = await readSchema(client, fn);
  const examples = { ...(doc?.components.examples ?? {}) };
  if (event === null) delete examples[name];
  else examples[name] = { value: event };
  const content = JSON.stringify({
    openapi: "3.0.0",
    info: { version: "1.0.0", title: "Event" },
    paths: {},
    components: { examples },
  } satisfies SchemaDoc);
  if (doc) {
    await client.send(new UpdateSchemaCommand({ RegistryName: REGISTRY, SchemaName: schemaName(fn), Type: "OpenApi3", Content: content }));
    return;
  }
  if (event === null) throw new HttpError(404, "NotFound", `No shareable event named "${name}".`);
  try {
    await client.send(new CreateRegistryCommand({ RegistryName: REGISTRY }));
  } catch (error) {
    if ((error as { name?: string }).name !== "ConflictException") throw error;
  }
  await client.send(new CreateSchemaCommand({ RegistryName: REGISTRY, SchemaName: schemaName(fn), Type: "OpenApi3", Content: content }));
}

/** Test event names: letters, numbers, hyphens, underscores and dots, up to 25 characters. */
export function eventNameParam(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9._-]{1,25}$/.test(value)) {
    throw new HttpError(400, "InvalidEventName", "Event names use up to 25 letters, numbers, dots, hyphens and underscores.");
  }
  return value;
}
