import "server-only";
import {
  DeleteScalingPolicyCommand,
  DeregisterScalableTargetCommand,
  DescribeScalableTargetsCommand,
  DescribeScalingPoliciesCommand,
  PutScalingPolicyCommand,
  RegisterScalableTargetCommand,
  type ScalableDimension,
} from "@aws-sdk/client-application-auto-scaling";
import { DeleteAlarmsCommand, DescribeAlarmsCommand } from "@aws-sdk/client-cloudwatch";
import {
  CreateBackupCommand,
  CreateTableCommand,
  DeleteItemCommand,
  DeleteResourcePolicyCommand,
  DeleteTableCommand,
  DescribeContinuousBackupsCommand,
  DescribeKinesisStreamingDestinationCommand,
  DescribeTableCommand,
  DescribeTimeToLiveCommand,
  DisableKinesisStreamingDestinationCommand,
  EnableKinesisStreamingDestinationCommand,
  GetItemCommand,
  GetResourcePolicyCommand,
  ListContributorInsightsCommand,
  ListTablesCommand,
  ListTagsOfResourceCommand,
  PutItemCommand,
  PutResourcePolicyCommand,
  QueryCommand,
  ScanCommand,
  TagResourceCommand,
  UntagResourceCommand,
  UpdateContinuousBackupsCommand,
  UpdateContributorInsightsCommand,
  UpdateTableCommand,
  UpdateTimeToLiveCommand,
  waitUntilTableExists,
  type AttributeDefinition,
  type AttributeValue as SdkAttributeValue,
  type DynamoDBClient,
  type GlobalSecondaryIndex,
  type KeySchemaElement,
  type LocalSecondaryIndex,
  type Projection as SdkProjection,
  type SSESpecification,
  type TableDescription,
  type UpdateTableCommandInput,
} from "@aws-sdk/client-dynamodb";
import { ListAliasesCommand } from "@aws-sdk/client-kms";
import { CreateEventSourceMappingCommand, DeleteEventSourceMappingCommand, ListEventSourceMappingsCommand } from "@aws-sdk/client-lambda";
import {
  buildFilterExpression,
  type AutoScaling,
  type BillingMode,
  type EncryptionType,
  type Filter,
  type IndexInfo,
  type Item,
  type KeyAttribute,
  type KeyType,
  type Projection,
  type SortOperator,
  type StreamViewType,
  type TableClass,
  type TableSettings,
  type TableSummary,
} from "@/lib/dynamodb";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { Target } from "@/server/services/s3";

export const ddb = (t: Target): Promise<DynamoDBClient> => getClient("dynamodb", t.port, t.region);
const scaling = (t: Target) => getClient("autoscaling", t.port, t.region);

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

export const toSdkItem = (item: Item) => toSdk(item) as Record<string, SdkAttributeValue>;
export const fromSdkItem = (item: Record<string, SdkAttributeValue>) => fromSdk(item) as Item;

/** Runs a call, turning "not found" errors into null. */
export async function optional<T>(call: () => Promise<T>, ...names: string[]): Promise<T | null> {
  try {
    return await call();
  } catch (e) {
    if (e instanceof Error && ["ResourceNotFoundException", "PolicyNotFoundException", ...names].includes(e.name)) return null;
    throw e;
  }
}

// ---------- Tables ----------

function keysOf(schema: KeySchemaElement[] | undefined, attributes: AttributeDefinition[] | undefined) {
  const typeOf = (name?: string) => (attributes?.find((a) => a.AttributeName === name)?.AttributeType ?? "S") as KeyType;
  const hash = schema?.find((k) => k.KeyType === "HASH")?.AttributeName;
  const range = schema?.find((k) => k.KeyType === "RANGE")?.AttributeName;
  return {
    partitionKey: hash ? { name: hash, type: typeOf(hash) } : undefined,
    sortKey: range ? { name: range, type: typeOf(range) } : undefined,
  };
}

/** The key behind the alias aws/dynamodb: tables encrypted with it use the "AWS managed key". */
async function managedKeyId(t: Target): Promise<string | undefined> {
  const kms = await getClient("kms", t.port, t.region);
  const { Aliases } = await kms.send(new ListAliasesCommand({}));
  return Aliases?.find((a) => a.AliasName === "alias/aws/dynamodb")?.TargetKeyId;
}

function summarize(t: TableDescription, managedKey: string | undefined): TableSummary {
  const projection = (p?: SdkProjection) => ({ projection: (p?.ProjectionType ?? "ALL") as Projection, nonKeyAttributes: p?.NonKeyAttributes ?? [] });
  const sse = t.SSEDescription;
  const encrypted = sse && (sse.Status === "ENABLED" || sse.Status === "ENABLING" || sse.Status === "UPDATING");
  return {
    name: t.TableName!,
    arn: t.TableArn ?? "",
    status: t.TableStatus ?? "ACTIVE",
    ...keysOf(t.KeySchema, t.AttributeDefinitions),
    billingMode: t.BillingModeSummary?.BillingMode === "PAY_PER_REQUEST" ? "PAY_PER_REQUEST" : "PROVISIONED",
    readCapacity: t.ProvisionedThroughput?.ReadCapacityUnits || undefined,
    writeCapacity: t.ProvisionedThroughput?.WriteCapacityUnits || undefined,
    itemCount: t.ItemCount ?? 0,
    sizeBytes: t.TableSizeBytes ?? 0,
    createdAt: t.CreationDateTime?.toISOString(),
    tableClass: (t.TableClassSummary?.TableClass as TableClass) ?? "STANDARD",
    deletionProtection: Boolean(t.DeletionProtectionEnabled),
    encryption: encrypted
      ? { type: managedKey && sse.KMSMasterKeyArn?.endsWith(managedKey) ? "AWS_MANAGED" : "CUSTOMER_MANAGED", keyArn: sse.KMSMasterKeyArn }
      : { type: "OWNED" },
    stream: {
      enabled: Boolean(t.StreamSpecification?.StreamEnabled),
      viewType: t.StreamSpecification?.StreamViewType as StreamViewType | undefined,
      arn: t.StreamSpecification?.StreamEnabled ? t.LatestStreamArn : undefined,
      label: t.StreamSpecification?.StreamEnabled ? t.LatestStreamLabel : undefined,
    },
    replicas: (t.Replicas ?? []).map((r) => ({ region: r.RegionName!, status: r.ReplicaStatus ?? "ACTIVE" })),
    indexes: [
      ...(t.GlobalSecondaryIndexes ?? []).map(
        (i): IndexInfo => ({
          name: i.IndexName!,
          type: "GSI",
          ...keysOf(i.KeySchema, t.AttributeDefinitions),
          ...projection(i.Projection),
          status: i.IndexStatus ?? "ACTIVE",
          backfilling: i.Backfilling,
          readCapacity: i.ProvisionedThroughput?.ReadCapacityUnits || undefined,
          writeCapacity: i.ProvisionedThroughput?.WriteCapacityUnits || undefined,
          itemCount: i.ItemCount,
          sizeBytes: i.IndexSizeBytes,
        }),
      ),
      ...(t.LocalSecondaryIndexes ?? []).map(
        (i): IndexInfo => ({
          name: i.IndexName!,
          type: "LSI",
          ...keysOf(i.KeySchema, t.AttributeDefinitions),
          ...projection(i.Projection),
          status: "ACTIVE",
          itemCount: i.ItemCount,
          sizeBytes: i.IndexSizeBytes,
        }),
      ),
    ],
  };
}

export async function describeTable(t: Target, name: string, managedKey?: string): Promise<TableSummary> {
  const { Table } = await (await ddb(t)).send(new DescribeTableCommand({ TableName: name }));
  const key = Table?.SSEDescription?.KMSMasterKeyArn && managedKey === undefined ? await managedKeyId(t) : managedKey;
  return summarize(Table!, key);
}

async function tableNames(t: Target): Promise<string[]> {
  const client = await ddb(t);
  const names: string[] = [];
  let start: string | undefined;
  do {
    const page = await client.send(new ListTablesCommand({ ExclusiveStartTableName: start }));
    names.push(...(page.TableNames ?? []));
    start = page.LastEvaluatedTableName;
  } while (start);
  return names;
}

/** All tables with their details (the console's table list shows keys, capacity and more). */
export async function listTables(t: Target): Promise<TableSummary[]> {
  const names = await tableNames(t);
  if (!names.length) return [];
  const managedKey = (await managedKeyId(t)) ?? "";
  // A table can disappear between the list and the describe call.
  const tables = await Promise.all(names.map((name) => optional(() => describeTable(t, name, managedKey))));
  return tables.filter((x): x is TableSummary => x !== null);
}

export const countTables = async (t: Target) => (await tableNames(t)).length;

/** Updates are refused while a table or index is changing, so later steps wait for ACTIVE. */
export async function waitActive(t: Target, name: string, seconds = 60) {
  const client = await ddb(t);
  for (let i = 0; i < seconds; i++) {
    const { Table } = await client.send(new DescribeTableCommand({ TableName: name }));
    const busy = Table?.TableStatus !== "ACTIVE" || (Table.GlobalSecondaryIndexes ?? []).some((g) => g.IndexStatus !== "ACTIVE");
    if (!busy) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new HttpError(504, "TableBusy", `${name} is still being updated. Try again in a moment.`);
}

export interface Capacity {
  /** Fixed capacity units, used when auto scaling is off. */
  units: number;
  autoScaling: AutoScaling | null;
}

export interface IndexInput {
  name: string;
  partitionKey: KeyAttribute;
  sortKey?: KeyAttribute;
  projection: Projection;
  nonKeyAttributes: string[];
}

export interface EncryptionInput {
  type: EncryptionType;
  keyArn?: string;
}

export interface CreateTableInput {
  name: string;
  partitionKey: KeyAttribute;
  sortKey?: KeyAttribute;
  tableClass: TableClass;
  billingMode: BillingMode;
  read: Capacity;
  write: Capacity;
  globalIndexes: IndexInput[];
  /** Local indexes share the table's partition key, so only their sort key is used. */
  localIndexes: IndexInput[];
  encryption: EncryptionInput;
  deletionProtection: boolean;
  tags: { key: string; value: string }[];
}

const sdkProjection = (i: IndexInput): SdkProjection => ({
  ProjectionType: i.projection,
  NonKeyAttributes: i.projection === "INCLUDE" ? i.nonKeyAttributes : undefined,
});

const keySchema = (pk: KeyAttribute, sk?: KeyAttribute): KeySchemaElement[] => [
  { AttributeName: pk.name, KeyType: "HASH" },
  ...(sk ? [{ AttributeName: sk.name, KeyType: "RANGE" as const }] : []),
];

/** Attribute definitions for every key attribute, once each. Two keys can't share a name with different types. */
function definitions(keys: KeyAttribute[]): AttributeDefinition[] {
  const seen = new Map<string, KeyType>();
  for (const k of keys) {
    const type = seen.get(k.name);
    if (type && type !== k.type) {
      throw new HttpError(400, "InvalidKey", `"${k.name}" is used as a key with two different types (${type} and ${k.type}).`);
    }
    seen.set(k.name, k.type);
  }
  return [...seen].map(([name, type]) => ({ AttributeName: name, AttributeType: type }));
}

function sseSpecification(e: EncryptionInput): SSESpecification {
  if (e.type === "OWNED") return { Enabled: false };
  return { Enabled: true, SSEType: "KMS", KMSMasterKeyId: e.type === "CUSTOMER_MANAGED" ? e.keyArn : undefined };
}

/** With auto scaling on, the table starts at the minimum capacity. */
const throughputOf = (read: Capacity, write: Capacity) => ({
  ReadCapacityUnits: read.autoScaling?.min ?? read.units,
  WriteCapacityUnits: write.autoScaling?.min ?? write.units,
});

export async function createTable(t: Target, input: CreateTableInput) {
  const client = await ddb(t);
  const provisioned = input.billingMode === "PROVISIONED";
  const keys = [
    input.partitionKey,
    ...(input.sortKey ? [input.sortKey] : []),
    ...input.globalIndexes.flatMap((i) => [i.partitionKey, ...(i.sortKey ? [i.sortKey] : [])]),
    ...input.localIndexes.flatMap((i) => (i.sortKey ? [i.sortKey] : [])),
  ];
  await client.send(
    new CreateTableCommand({
      TableName: input.name,
      AttributeDefinitions: definitions(keys),
      KeySchema: keySchema(input.partitionKey, input.sortKey),
      BillingMode: input.billingMode,
      ProvisionedThroughput: provisioned ? throughputOf(input.read, input.write) : undefined,
      TableClass: input.tableClass,
      DeletionProtectionEnabled: input.deletionProtection,
      SSESpecification: sseSpecification(input.encryption),
      GlobalSecondaryIndexes: input.globalIndexes.length
        ? input.globalIndexes.map(
            (i): GlobalSecondaryIndex => ({
              IndexName: i.name,
              KeySchema: keySchema(i.partitionKey, i.sortKey),
              Projection: sdkProjection(i),
              ProvisionedThroughput: provisioned ? throughputOf(input.read, input.write) : undefined,
            }),
          )
        : undefined,
      LocalSecondaryIndexes: input.localIndexes.length
        ? input.localIndexes.map(
            (i): LocalSecondaryIndex => ({ IndexName: i.name, KeySchema: keySchema(input.partitionKey, i.sortKey), Projection: sdkProjection(i) }),
          )
        : undefined,
      Tags: input.tags.length ? input.tags.map((x) => ({ Key: x.key, Value: x.value })) : undefined,
    }),
  );
  // Writes fail while the table is CREATING, so wait until it is ACTIVE.
  await waitUntilTableExists({ client, maxWaitTime: 60, minDelay: 1, maxDelay: 2 }, { TableName: input.name });
  if (provisioned) {
    const resources = [`table/${input.name}`, ...input.globalIndexes.map((i) => `table/${input.name}/index/${i.name}`)];
    for (const resource of resources) await applyAutoScaling(t, resource, input.read.autoScaling, input.write.autoScaling);
  }
}

export interface DeleteTableOptions {
  /** "Create an on-demand backup of <table> before deleting it". */
  backupName: string | null;
  /** "Delete all CloudWatch alarms for <table>". */
  deleteAlarms: boolean;
}

export async function deleteTable(t: Target, name: string, options: DeleteTableOptions) {
  const client = await ddb(t);
  // Check first, so a refused delete doesn't leave a backup behind.
  const table = await describeTable(t, name);
  if (table.deletionProtection) {
    throw new HttpError(400, "DeletionProtected", `${name} has deletion protection turned on. Turn it off on the Additional settings tab first.`);
  }
  if (table.status !== "ACTIVE" || table.indexes.some((i) => i.status !== "ACTIVE")) {
    throw new HttpError(409, "ResourceInUseException", `${name} is being updated. Try again when the table and its indexes are active.`);
  }
  if (options.backupName) await client.send(new CreateBackupCommand({ TableName: name, BackupName: options.backupName }));
  await client.send(new DeleteTableCommand({ TableName: name }));
  for (const resource of [`table/${name}`, ...table.indexes.filter((i) => i.type === "GSI").map((i) => `table/${name}/index/${i.name}`)]) {
    await applyAutoScaling(t, resource, null, null);
  }
  if (options.deleteAlarms) {
    const cw = await getClient("cloudwatch", t.port, t.region);
    const { MetricAlarms } = await cw.send(new DescribeAlarmsCommand({}));
    const names = (MetricAlarms ?? [])
      .filter((a) => a.Namespace === "AWS/DynamoDB" && a.Dimensions?.some((d) => d.Name === "TableName" && d.Value === name))
      .map((a) => a.AlarmName!);
    if (names.length) await cw.send(new DeleteAlarmsCommand({ AlarmNames: names }));
  }
}

// ---------- Auto scaling ----------

function dimensionsOf(resource: string) {
  const kind = resource.includes("/index/") ? "index" : "table";
  return {
    read: `dynamodb:${kind}:ReadCapacityUnits` as ScalableDimension,
    write: `dynamodb:${kind}:WriteCapacityUnits` as ScalableDimension,
  };
}

async function scalingOf(t: Target, resource: string): Promise<{ read?: AutoScaling; write?: AutoScaling }> {
  const client = await scaling(t);
  const [targets, policies] = await Promise.all([
    client.send(new DescribeScalableTargetsCommand({ ServiceNamespace: "dynamodb", ResourceIds: [resource] })),
    client.send(new DescribeScalingPoliciesCommand({ ServiceNamespace: "dynamodb", ResourceId: resource })),
  ]);
  const dims = dimensionsOf(resource);
  const one = (dimension: ScalableDimension): AutoScaling | undefined => {
    const target = targets.ScalableTargets?.find((x) => x.ScalableDimension === dimension);
    if (!target) return undefined;
    const policy = policies.ScalingPolicies?.find((p) => p.ScalableDimension === dimension);
    return { min: target.MinCapacity ?? 1, max: target.MaxCapacity ?? 1, target: policy?.TargetTrackingScalingPolicyConfiguration?.TargetValue ?? 70 };
  };
  return { read: one(dims.read), write: one(dims.write) };
}

/** Registers (or removes, for null) a target-tracking policy per dimension, as the console does. */
async function applyAutoScaling(t: Target, resource: string, read: AutoScaling | null, write: AutoScaling | null) {
  const client = await scaling(t);
  const dims = dimensionsOf(resource);
  for (const [which, setting] of [
    ["read", read],
    ["write", write],
  ] as const) {
    const dimension = dims[which];
    const metric = which === "read" ? "DynamoDBReadCapacityUtilization" : "DynamoDBWriteCapacityUtilization";
    const policyName = `$${resource.replace(/\//g, "-")}-scaling-policy-${which}`;
    const ids = { ServiceNamespace: "dynamodb" as const, ResourceId: resource, ScalableDimension: dimension };
    if (setting) {
      await client.send(new RegisterScalableTargetCommand({ ...ids, MinCapacity: setting.min, MaxCapacity: setting.max }));
      await client.send(
        new PutScalingPolicyCommand({
          ...ids,
          PolicyName: policyName,
          PolicyType: "TargetTrackingScaling",
          TargetTrackingScalingPolicyConfiguration: { TargetValue: setting.target, PredefinedMetricSpecification: { PredefinedMetricType: metric } },
        }),
      );
    } else {
      const { ScalableTargets } = await client.send(new DescribeScalableTargetsCommand({ ServiceNamespace: "dynamodb", ResourceIds: [resource], ScalableDimension: dimension }));
      if (!ScalableTargets?.length) continue;
      await optional(() => client.send(new DeleteScalingPolicyCommand({ ...ids, PolicyName: policyName })), "ObjectNotFoundException");
      await client.send(new DeregisterScalableTargetCommand(ids));
    }
  }
}

// ---------- Settings ----------

export async function getSettings(t: Target, table: TableSummary): Promise<TableSettings> {
  const client = await ddb(t);
  const name = table.name;
  const lambda = await getClient("lambda", t.port, t.region);
  const [ttl, backups, tags, insights, kinesis, autoScaling, policy, mappings] = await Promise.all([
    client.send(new DescribeTimeToLiveCommand({ TableName: name })),
    client.send(new DescribeContinuousBackupsCommand({ TableName: name })),
    client.send(new ListTagsOfResourceCommand({ ResourceArn: table.arn })),
    client.send(new ListContributorInsightsCommand({ TableName: name })),
    client.send(new DescribeKinesisStreamingDestinationCommand({ TableName: name })),
    scalingOf(t, `table/${name}`),
    optional(() => client.send(new GetResourcePolicyCommand({ ResourceArn: table.arn }))),
    table.stream.arn ? lambda.send(new ListEventSourceMappingsCommand({ EventSourceArn: table.stream.arn })) : null,
  ]);
  const pitr = backups.ContinuousBackupsDescription?.PointInTimeRecoveryDescription;
  const insight = (index: string | null) => ({
    index,
    status: insights.ContributorInsightsSummaries?.find((s) => (s.IndexName ?? null) === index)?.ContributorInsightsStatus ?? "DISABLED",
  });
  return {
    ttl: { status: ttl.TimeToLiveDescription?.TimeToLiveStatus ?? "DISABLED", attribute: ttl.TimeToLiveDescription?.AttributeName },
    pitr: {
      status: pitr?.PointInTimeRecoveryStatus ?? "DISABLED",
      periodDays: pitr?.RecoveryPeriodInDays,
      earliest: pitr?.EarliestRestorableDateTime?.toISOString(),
      latest: pitr?.LatestRestorableDateTime?.toISOString(),
    },
    tags: (tags.Tags ?? []).map((x) => ({ key: x.Key!, value: x.Value ?? "" })),
    contributorInsights: [insight(null), ...table.indexes.filter((i) => i.type === "GSI").map((i) => insight(i.name))],
    kinesis: (kinesis.KinesisDataStreamDestinations ?? []).map((k) => ({
      streamArn: k.StreamArn!,
      status: k.DestinationStatus ?? "ACTIVE",
      precision: k.ApproximateCreationDateTimePrecision,
    })),
    autoScaling,
    policy: policy?.Policy ?? null,
    triggers: (mappings?.EventSourceMappings ?? []).map((m) => ({
      uuid: m.UUID!,
      functionArn: m.FunctionArn ?? "",
      functionName: (m.FunctionArn ?? "").split(":")[6] ?? "",
      state: m.State ?? "",
      batchSize: m.BatchSize,
      lastModified: m.LastModified?.toISOString(),
    })),
  };
}

async function updateTable(t: Target, name: string, input: Omit<UpdateTableCommandInput, "TableName">) {
  return (await ddb(t)).send(new UpdateTableCommand({ TableName: name, ...input }));
}

export interface CapacityInput {
  billingMode: BillingMode;
  read: Capacity;
  write: Capacity;
  /** "Use the same read/write capacity settings for all global secondary indexes". */
  sameForIndexes: boolean;
}

export async function setCapacity(t: Target, name: string, input: CapacityInput) {
  const table = await describeTable(t, name);
  const gsis = table.indexes.filter((i) => i.type === "GSI");
  const provisioned = input.billingMode === "PROVISIONED";
  const throughput = throughputOf(input.read, input.write);
  const changes: Omit<UpdateTableCommandInput, "TableName"> = {};
  if (input.billingMode !== table.billingMode) changes.BillingMode = input.billingMode;
  if (provisioned && (throughput.ReadCapacityUnits !== table.readCapacity || throughput.WriteCapacityUnits !== table.writeCapacity)) {
    changes.ProvisionedThroughput = throughput;
  }
  // Switching to provisioned needs capacity for every index too.
  if (provisioned && gsis.length && (input.sameForIndexes || table.billingMode !== "PROVISIONED")) {
    changes.GlobalSecondaryIndexUpdates = gsis.map((g) => ({ Update: { IndexName: g.name, ProvisionedThroughput: throughput } }));
  }
  if (Object.keys(changes).length) {
    await updateTable(t, name, changes);
    await waitActive(t, name);
  }
  const read = provisioned ? input.read.autoScaling : null;
  const write = provisioned ? input.write.autoScaling : null;
  await applyAutoScaling(t, `table/${name}`, read, write);
  if (!provisioned || input.sameForIndexes) {
    for (const g of gsis) await applyAutoScaling(t, `table/${name}/index/${g.name}`, read, write);
  }
}

export async function setTtl(t: Target, name: string, input: { enabled: boolean; attribute: string }) {
  await (await ddb(t)).send(new UpdateTimeToLiveCommand({ TableName: name, TimeToLiveSpecification: { Enabled: input.enabled, AttributeName: input.attribute } }));
}

export async function setPitr(t: Target, name: string, input: { enabled: boolean; periodDays?: number }) {
  await (await ddb(t)).send(
    new UpdateContinuousBackupsCommand({
      TableName: name,
      PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: input.enabled, RecoveryPeriodInDays: input.enabled ? input.periodDays : undefined },
    }),
  );
}

export const setStream = (t: Target, name: string, viewType: StreamViewType | null) =>
  updateTable(t, name, { StreamSpecification: viewType ? { StreamEnabled: true, StreamViewType: viewType } : { StreamEnabled: false } });

export const setDeletionProtection = (t: Target, name: string, enabled: boolean) => updateTable(t, name, { DeletionProtectionEnabled: enabled });

export const setTableClass = (t: Target, name: string, tableClass: TableClass) => updateTable(t, name, { TableClass: tableClass });

export const setEncryption = (t: Target, name: string, input: EncryptionInput) => updateTable(t, name, { SSESpecification: sseSpecification(input) });

export async function setTags(t: Target, arn: string, tags: { key: string; value: string }[]) {
  const client = await ddb(t);
  const current = (await client.send(new ListTagsOfResourceCommand({ ResourceArn: arn }))).Tags ?? [];
  const removed = current.filter((c) => !tags.some((x) => x.key === c.Key)).map((c) => c.Key!);
  if (removed.length) await client.send(new UntagResourceCommand({ ResourceArn: arn, TagKeys: removed }));
  const changed = tags.filter((x) => !current.some((c) => c.Key === x.key && (c.Value ?? "") === x.value));
  if (changed.length) await client.send(new TagResourceCommand({ ResourceArn: arn, Tags: changed.map((x) => ({ Key: x.key, Value: x.value })) }));
  if (!removed.length && !changed.length) return;
  // Tag changes are applied asynchronously, as in AWS: wait (up to 10 s) until they show, so the page reads them back.
  const want = JSON.stringify([...tags].map((x) => [x.key, x.value]).sort());
  for (let i = 0; i < 20; i++) {
    const now = (await client.send(new ListTagsOfResourceCommand({ ResourceArn: arn }))).Tags ?? [];
    if (JSON.stringify(now.map((c) => [c.Key, c.Value ?? ""]).sort()) === want) return;
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** Turns Contributor Insights on or off for the table (index null) and each index. */
export async function setContributorInsights(t: Target, name: string, settings: { index: string | null; enabled: boolean }[]) {
  const client = await ddb(t);
  const current = (await client.send(new ListContributorInsightsCommand({ TableName: name }))).ContributorInsightsSummaries ?? [];
  for (const s of settings) {
    const status = current.find((c) => (c.IndexName ?? null) === s.index)?.ContributorInsightsStatus ?? "DISABLED";
    const on = status === "ENABLED" || status === "ENABLING";
    if (on === s.enabled) continue;
    await client.send(
      new UpdateContributorInsightsCommand({ TableName: name, IndexName: s.index ?? undefined, ContributorInsightsAction: s.enabled ? "ENABLE" : "DISABLE" }),
    );
  }
}

export type KinesisInput = { streamArn: string; precision: "MILLISECOND" | "MICROSECOND" } | { disable: string };

export async function setKinesis(t: Target, name: string, input: KinesisInput) {
  const client = await ddb(t);
  if ("disable" in input) {
    await client.send(new DisableKinesisStreamingDestinationCommand({ TableName: name, StreamArn: input.disable }));
  } else {
    await client.send(
      new EnableKinesisStreamingDestinationCommand({
        TableName: name,
        StreamArn: input.streamArn,
        EnableKinesisStreamingConfiguration: { ApproximateCreationDateTimePrecision: input.precision },
      }),
    );
  }
}

/** Saves or deletes the resource-based policy, then waits until the change is visible: it applies a moment later. */
export async function setPolicy(t: Target, arn: string, policy: string | null) {
  const client = await ddb(t);
  let revision: string | undefined;
  if (policy) revision = (await client.send(new PutResourcePolicyCommand({ ResourceArn: arn, Policy: policy }))).RevisionId;
  else await client.send(new DeleteResourcePolicyCommand({ ResourceArn: arn }));
  for (let i = 0; i < 20; i++) {
    const current = await optional(() => client.send(new GetResourcePolicyCommand({ ResourceArn: arn })));
    if (policy ? current?.RevisionId === revision : !current) return;
    await new Promise((r) => setTimeout(r, 500));
  }
}

export interface CreateIndexInput extends IndexInput {
  read: Capacity;
  write: Capacity;
}

export async function createIndex(t: Target, name: string, input: CreateIndexInput) {
  const table = await describeTable(t, name);
  if (table.indexes.some((i) => i.name === input.name)) throw new HttpError(400, "IndexExists", `The table already has an index named ${input.name}.`);
  const keys = [table.partitionKey!, ...(table.sortKey ? [table.sortKey] : []), input.partitionKey, ...(input.sortKey ? [input.sortKey] : [])];
  const provisioned = table.billingMode === "PROVISIONED";
  await updateTable(t, name, {
    AttributeDefinitions: definitions(keys),
    GlobalSecondaryIndexUpdates: [
      {
        Create: {
          IndexName: input.name,
          KeySchema: keySchema(input.partitionKey, input.sortKey),
          Projection: sdkProjection(input),
          ProvisionedThroughput: provisioned ? throughputOf(input.read, input.write) : undefined,
        },
      },
    ],
  });
  if (provisioned && (input.read.autoScaling || input.write.autoScaling)) {
    await waitActive(t, name);
    await applyAutoScaling(t, `table/${name}/index/${input.name}`, input.read.autoScaling, input.write.autoScaling);
  }
}

export async function deleteIndex(t: Target, name: string, index: string) {
  await updateTable(t, name, { GlobalSecondaryIndexUpdates: [{ Delete: { IndexName: index } }] });
  await applyAutoScaling(t, `table/${name}/index/${index}`, null, null);
}

export const setReplica = (t: Target, name: string, region: string, action: "Create" | "Delete") =>
  updateTable(t, name, { ReplicaUpdates: [action === "Create" ? { Create: { RegionName: region } } : { Delete: { RegionName: region } }] });

export async function createStreamTrigger(t: Target, streamArn: string, functionName: string, batchSize: number) {
  await (await getClient("lambda", t.port, t.region)).send(
    new CreateEventSourceMappingCommand({ EventSourceArn: streamArn, FunctionName: functionName, BatchSize: batchSize, StartingPosition: "LATEST" }),
  );
}

export async function deleteStreamTrigger(t: Target, uuid: string) {
  await (await getClient("lambda", t.port, t.region)).send(new DeleteEventSourceMappingCommand({ UUID: uuid }));
}

// ---------- Items ----------

export interface ExploreInput {
  mode: "scan" | "query";
  index?: string;
  partitionValue?: string;
  sortOperator?: SortOperator;
  sortValue?: string;
  sortValue2?: string;
  filters: Filter[];
  /** Query results come in ascending sort key order unless this is false. */
  ascending: boolean;
  limit: number;
  startKey?: Item;
}

/** Runs a scan or a query and returns one page of items in DynamoDB JSON. */
export async function exploreItems(t: Target, table: string, input: ExploreInput) {
  const client = await ddb(t);
  const filter = buildFilterExpression(input.filters);
  const names: Record<string, string> = { ...filter?.names };
  const values: Item = { ...filter?.values };
  const common = {
    TableName: table,
    IndexName: input.index || undefined,
    Limit: input.limit,
    ExclusiveStartKey: input.startKey ? toSdkItem(input.startKey) : undefined,
    FilterExpression: filter?.expression,
  };
  const expressionParts = () => ({
    ExpressionAttributeNames: Object.keys(names).length ? names : undefined,
    ExpressionAttributeValues: Object.keys(values).length ? toSdkItem(values) : undefined,
  });
  const page = (r: { Items?: Record<string, SdkAttributeValue>[]; LastEvaluatedKey?: Record<string, SdkAttributeValue>; Count?: number; ScannedCount?: number }) => ({
    items: (r.Items ?? []).map(fromSdkItem),
    lastKey: r.LastEvaluatedKey ? fromSdkItem(r.LastEvaluatedKey) : undefined,
    count: r.Count ?? 0,
    scannedCount: r.ScannedCount ?? 0,
  });

  if (input.mode === "scan") return page(await client.send(new ScanCommand({ ...common, ...expressionParts() })));

  // Query: find the key attributes of the table or the chosen index.
  const info = await describeTable(t, table);
  const keys = input.index ? info.indexes.find((i) => i.name === input.index) : info;
  if (!keys?.partitionKey) throw new HttpError(400, "UnknownIndex", `"${input.index}" isn't an index of ${table}.`);
  if (!input.partitionValue) {
    throw new HttpError(400, "MissingPartitionValue", `Enter a value for the partition key "${keys.partitionKey.name}".`);
  }
  const typed = (type: KeyType, raw: string) => ({ [type]: raw }) as Item[string];
  names["#pk"] = keys.partitionKey.name;
  values[":pk"] = typed(keys.partitionKey.type, input.partitionValue);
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
  return page(await client.send(new QueryCommand({ ...common, KeyConditionExpression: condition, ScanIndexForward: input.ascending, ...expressionParts() })));
}

export async function getItem(t: Target, table: string, key: Item): Promise<Item | null> {
  const { Item: item } = await (await ddb(t)).send(new GetItemCommand({ TableName: table, Key: toSdkItem(key) }));
  return item ? fromSdkItem(item) : null;
}

const sameKey = (a: Item, b: Item) => Object.keys(a).every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));

/**
 * Saves an item. Creating must not replace an existing item with the same key, so it uses a
 * condition; editing writes the whole item. An edit that changes the key writes the item under
 * its new key and deletes the old one.
 */
export async function putItem(t: Target, table: string, item: Item, mode: "create" | "replace", originalKey?: Item) {
  const info = await describeTable(t, table);
  const client = await ddb(t);
  const moved = Boolean(originalKey && !sameKey(originalKey, item));
  await client.send(
    new PutItemCommand({
      TableName: table,
      Item: toSdkItem(item),
      ...(mode === "create" || moved
        ? { ConditionExpression: "attribute_not_exists(#pk)", ExpressionAttributeNames: { "#pk": info.partitionKey!.name } }
        : {}),
    }),
  );
  if (moved) await client.send(new DeleteItemCommand({ TableName: table, Key: toSdkItem(originalKey!) }));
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

/** "Get live item count": scans the whole table, counting only. */
export async function countItems(t: Target, table: string) {
  const client = await ddb(t);
  let count = 0;
  let start: Record<string, SdkAttributeValue> | undefined;
  do {
    const page = await client.send(new ScanCommand({ TableName: table, Select: "COUNT", ExclusiveStartKey: start }));
    count += page.Count ?? 0;
    start = page.LastEvaluatedKey;
  } while (start);
  return { count };
}
