import "server-only";
import {
  CreateTableCommand,
  DeleteItemCommand,
  DeleteTableCommand,
  DescribeTableCommand,
  ListTablesCommand,
  PutItemCommand,
  QueryCommand,
  ScanCommand,
  waitUntilTableExists,
  type AttributeDefinition,
  type AttributeValue as SdkAttributeValue,
  type DynamoDBClient,
  type KeySchemaElement,
  type TableDescription,
} from "@aws-sdk/client-dynamodb";
import type { Item, KeyAttribute, KeyType, SortOperator, TableSummary } from "@/lib/dynamodb";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { Target } from "@/server/services/s3";

const ddb = (t: Target): Promise<DynamoDBClient> => getClient("dynamodb", t.port, t.region);

// Binary values travel as base64 text in our API (like the CLI); the SDK wants bytes.
function toSdk(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toSdk);
  if (!value || typeof value !== "object") return value;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 1) {
    const [type, v] = entries[0];
    if (type === "B" && typeof v === "string") return { B: Buffer.from(v, "base64") };
    if (type === "BS" && Array.isArray(v)) return { BS: v.map((x) => Buffer.from(String(x), "base64")) };
  }
  return Object.fromEntries(entries.map(([k, v]) => [k, toSdk(v)]));
}

function fromSdk(value: unknown): unknown {
  if (value instanceof Uint8Array) return Buffer.from(value).toString("base64");
  if (Array.isArray(value)) return value.map(fromSdk);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, fromSdk(v)]),
  );
}

const toSdkItem = (item: Item) => toSdk(item) as Record<string, SdkAttributeValue>;
const fromSdkItem = (item: Record<string, SdkAttributeValue>) => fromSdk(item) as Item;

function keysOf(schema: KeySchemaElement[] | undefined, attributes: AttributeDefinition[] | undefined) {
  const typeOf = (name?: string) =>
    (attributes?.find((a) => a.AttributeName === name)?.AttributeType ?? "S") as KeyType;
  const hash = schema?.find((k) => k.KeyType === "HASH")?.AttributeName;
  const range = schema?.find((k) => k.KeyType === "RANGE")?.AttributeName;
  return {
    partitionKey: hash ? { name: hash, type: typeOf(hash) } : undefined,
    sortKey: range ? { name: range, type: typeOf(range) } : undefined,
  };
}

function summarize(t: TableDescription): TableSummary {
  const keys = keysOf(t.KeySchema, t.AttributeDefinitions);
  return {
    name: t.TableName!,
    status: t.TableStatus,
    ...keys,
    billingMode: t.BillingModeSummary?.BillingMode === "PAY_PER_REQUEST" ? "PAY_PER_REQUEST" : "PROVISIONED",
    readCapacity: t.ProvisionedThroughput?.ReadCapacityUnits || undefined,
    writeCapacity: t.ProvisionedThroughput?.WriteCapacityUnits || undefined,
    itemCount: t.ItemCount,
    sizeBytes: t.TableSizeBytes,
    arn: t.TableArn,
    createdAt: t.CreationDateTime?.toISOString(),
    indexes: [
      ...(t.GlobalSecondaryIndexes ?? []).map((i) => ({
        name: i.IndexName!,
        type: "GSI" as const,
        ...keysOf(i.KeySchema, t.AttributeDefinitions),
        projection: i.Projection?.ProjectionType,
        status: i.IndexStatus,
      })),
      ...(t.LocalSecondaryIndexes ?? []).map((i) => ({
        name: i.IndexName!,
        type: "LSI" as const,
        ...keysOf(i.KeySchema, t.AttributeDefinitions),
        projection: i.Projection?.ProjectionType,
        status: "ACTIVE",
      })),
    ],
  };
}

export async function describeTable(t: Target, name: string): Promise<TableSummary> {
  const { Table } = await (await ddb(t)).send(new DescribeTableCommand({ TableName: name }));
  return summarize(Table!);
}

/** All tables with their details (the console's table list shows keys and capacity). */
export async function listTables(t: Target): Promise<TableSummary[]> {
  const client = await ddb(t);
  const names: string[] = [];
  let start: string | undefined;
  do {
    const page = await client.send(new ListTablesCommand({ ExclusiveStartTableName: start }));
    names.push(...(page.TableNames ?? []));
    start = page.LastEvaluatedTableName;
  } while (start);
  return Promise.all(names.map((name) => describeTable(t, name)));
}

/** Just the number of tables, without describing each one. */
export async function countTables(t: Target): Promise<number> {
  const client = await ddb(t);
  let count = 0;
  let start: string | undefined;
  do {
    const page = await client.send(new ListTablesCommand({ ExclusiveStartTableName: start }));
    count += page.TableNames?.length ?? 0;
    start = page.LastEvaluatedTableName;
  } while (start);
  return count;
}

export interface CreateTableInput {
  name: string;
  partitionKey: KeyAttribute;
  sortKey?: KeyAttribute;
  billingMode: "PAY_PER_REQUEST" | "PROVISIONED";
  readCapacity?: number;
  writeCapacity?: number;
}

export async function createTable(t: Target, input: CreateTableInput) {
  const client = await ddb(t);
  const keys = [input.partitionKey, ...(input.sortKey ? [input.sortKey] : [])];
  await client.send(
    new CreateTableCommand({
      TableName: input.name,
      AttributeDefinitions: keys.map((k) => ({ AttributeName: k.name, AttributeType: k.type })),
      KeySchema: [
        { AttributeName: input.partitionKey.name, KeyType: "HASH" },
        ...(input.sortKey ? [{ AttributeName: input.sortKey.name, KeyType: "RANGE" as const }] : []),
      ],
      BillingMode: input.billingMode,
      ProvisionedThroughput:
        input.billingMode === "PROVISIONED"
          ? { ReadCapacityUnits: input.readCapacity ?? 5, WriteCapacityUnits: input.writeCapacity ?? 5 }
          : undefined,
    }),
  );
  // Writes fail while the table is CREATING, so wait until it is ACTIVE.
  await waitUntilTableExists({ client, maxWaitTime: 60, minDelay: 1, maxDelay: 2 }, { TableName: input.name });
}

export async function deleteTable(t: Target, name: string) {
  await (await ddb(t)).send(new DeleteTableCommand({ TableName: name }));
}

export interface ExploreInput {
  mode: "scan" | "query";
  index?: string;
  partitionValue?: string;
  sortOperator?: SortOperator;
  sortValue?: string;
  sortValue2?: string;
  limit: number;
  startKey?: Item;
}

/** Runs a scan or a query and returns one page of items in DynamoDB JSON. */
export async function exploreItems(t: Target, table: string, input: ExploreInput) {
  const client = await ddb(t);
  const common = {
    TableName: table,
    IndexName: input.index || undefined,
    Limit: input.limit,
    ExclusiveStartKey: input.startKey ? toSdkItem(input.startKey) : undefined,
  };

  if (input.mode === "scan") {
    const r = await client.send(new ScanCommand(common));
    return {
      items: (r.Items ?? []).map(fromSdkItem),
      lastKey: r.LastEvaluatedKey ? fromSdkItem(r.LastEvaluatedKey) : undefined,
      scannedCount: r.ScannedCount,
    };
  }

  // Query: find the key attributes of the table or the chosen index.
  const info = await describeTable(t, table);
  const keys = input.index ? info.indexes.find((i) => i.name === input.index) : info;
  if (!keys?.partitionKey) throw new HttpError(400, "UnknownIndex", `"${input.index}" isn't an index of ${table}.`);
  if (!input.partitionValue) {
    throw new HttpError(400, "MissingPartitionValue", `Enter a value for the partition key "${keys.partitionKey.name}".`);
  }

  const typed = (type: KeyType, raw: string) => ({ [type]: raw }) as Item[string];
  const names: Record<string, string> = { "#pk": keys.partitionKey.name };
  const values: Item = { ":pk": typed(keys.partitionKey.type, input.partitionValue) };
  let condition = "#pk = :pk";

  if (keys.sortKey && input.sortOperator && input.sortValue) {
    names["#sk"] = keys.sortKey.name;
    values[":sk"] = typed(keys.sortKey.type, input.sortValue);
    if (input.sortOperator === "begins_with") condition += " AND begins_with(#sk, :sk)";
    else if (input.sortOperator === "between") {
      if (!input.sortValue2) throw new HttpError(400, "MissingSortValue", "Enter both values for Between.");
      values[":sk2"] = typed(keys.sortKey.type, input.sortValue2);
      condition += " AND #sk BETWEEN :sk AND :sk2";
    } else condition += ` AND #sk ${input.sortOperator} :sk`;
  }

  const r = await client.send(
    new QueryCommand({
      ...common,
      KeyConditionExpression: condition,
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: toSdkItem(values),
    }),
  );
  return {
    items: (r.Items ?? []).map(fromSdkItem),
    lastKey: r.LastEvaluatedKey ? fromSdkItem(r.LastEvaluatedKey) : undefined,
    scannedCount: r.ScannedCount,
  };
}

/**
 * Saves an item. A new item must not replace an existing one with the same key, so creating
 * uses a condition; editing replaces the item as a whole, as the console does.
 */
export async function putItem(t: Target, table: string, item: Item, mode: "create" | "replace") {
  const info = await describeTable(t, table);
  await (await ddb(t)).send(
    new PutItemCommand({
      TableName: table,
      Item: toSdkItem(item),
      ...(mode === "create"
        ? {
            ConditionExpression: "attribute_not_exists(#pk)",
            ExpressionAttributeNames: { "#pk": info.partitionKey!.name },
          }
        : {}),
    }),
  );
}

export async function deleteItems(t: Target, table: string, keys: Item[]) {
  const client = await ddb(t);
  for (const key of keys) await client.send(new DeleteItemCommand({ TableName: table, Key: toSdkItem(key) }));
  return { deleted: keys.length };
}

export function tableParam(value: string): string {
  if (!/^[A-Za-z0-9_.-]{3,255}$/.test(value)) {
    throw new HttpError(400, "InvalidTableName", `"${value}" is not a valid table name.`);
  }
  return value;
}
