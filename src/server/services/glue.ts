import "server-only";
import { UpdateWorkGroupCommand } from "@aws-sdk/client-athena";
import {
  CreateCrawlerCommand,
  CreateDatabaseCommand,
  CreateJobCommand,
  CreatePartitionCommand,
  CreateTableCommand,
  DeleteCrawlerCommand,
  DeleteDatabaseCommand,
  DeleteJobCommand,
  DeletePartitionCommand,
  DeleteTableCommand,
  GetCrawlerCommand,
  GetCrawlersCommand,
  GetDatabaseCommand,
  GetDatabasesCommand,
  GetJobRunsCommand,
  GetJobsCommand,
  GetPartitionsCommand,
  GetTableCommand,
  GetTablesCommand,
  GetTagsCommand,
  StartCrawlerCommand,
  StartJobRunCommand,
  StopCrawlerCommand,
  TagResourceCommand,
  UntagResourceCommand,
  UpdateDatabaseCommand,
  UpdateTableCommand,
  type Crawler,
  type GlueClient,
  type Table,
} from "@aws-sdk/client-glue";
import { CreateRoleCommand, GetRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateBucketCommand, HeadBucketCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import {
  buildGlueSerdeConfig,
  type GlueColumnDef,
  type GlueCrawlerItem,
  type GlueDatabaseItem,
  type GlueJobItem,
  type GlueJobRunItem,
  type GluePartitionItem,
  type GlueTableDetails,
  type GlueTableFormat,
  type GlueTableItem,
  type TagPair,
} from "@/lib/athena-glue";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";

type Target = { port: number; region: string };

const glue = (t: Target): Promise<GlueClient> => getClient("glue", t.port, t.region);
const iso = (d?: Date) => (d ? d.toISOString() : undefined);

export const DEFAULT_GLUE_ROLE = "Port9297GlueServiceRole";
export const DEMO_LAKE_BUCKET = "port9297-datalake-demo";
export const DEMO_LAKE_DB = "sample_lake";

export function glueDatabaseArn(region: string, name: string): string {
  return `arn:aws:glue:${region}:000000000000:database/${name}`;
}

export function glueTableArn(region: string, databaseName: string, tableName: string): string {
  return `arn:aws:glue:${region}:000000000000:table/${databaseName}/${tableName}`;
}

export function glueCrawlerArn(region: string, name: string): string {
  return `arn:aws:glue:${region}:000000000000:crawler/${name}`;
}

export function glueJobArn(region: string, name: string): string {
  return `arn:aws:glue:${region}:000000000000:job/${name}`;
}

export async function ensureGlueServiceRole(t: Target, roleName = DEFAULT_GLUE_ROLE): Promise<string> {
  const iam = await getClient("iam", t.port, t.region);
  try {
    const existing = await iam.send(new GetRoleCommand({ RoleName: roleName }));
    if (existing.Role?.Arn) return existing.Role.Arn;
  } catch {
    // create below
  }
  const created = await iam.send(
    new CreateRoleCommand({
      RoleName: roleName,
      Description: "Service role created by Port9297 for AWS Glue crawlers and ETL jobs.",
      AssumeRolePolicyDocument: JSON.stringify({
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Principal: { Service: "glue.amazonaws.com" },
            Action: "sts:AssumeRole",
          },
        ],
      }),
    }),
  );
  await iam
    .send(
      new PutRolePolicyCommand({
        RoleName: roleName,
        PolicyName: "Port9297GlueS3Access",
        PolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: [{ Effect: "Allow", Action: ["s3:*", "glue:*", "logs:*"], Resource: "*" }],
        }),
      }),
    )
    .catch(() => {});
  return created.Role?.Arn ?? `arn:aws:iam::000000000000:role/${roleName}`;
}

async function readGlueTags(client: GlueClient, arn: string): Promise<TagPair[]> {
  try {
    const res = await client.send(new GetTagsCommand({ ResourceArn: arn }));
    return Object.entries(res.Tags ?? {})
      .map(([key, value]) => ({ key, value: value ?? "" }))
      .sort((a, b) => a.key.localeCompare(b.key));
  } catch {
    return [];
  }
}

async function syncGlueTags(client: GlueClient, arn: string, nextTags: TagPair[]): Promise<void> {
  const existing = await readGlueTags(client, arn);
  const nextMap = new Map(nextTags.map((t) => [t.key, t.value]));
  const toRemove = existing.filter((t) => !nextMap.has(t.key)).map((t) => t.key);
  if (toRemove.length > 0) {
    await client.send(new UntagResourceCommand({ ResourceArn: arn, TagsToRemove: toRemove }));
  }
  if (nextTags.length > 0) {
    const record: Record<string, string> = {};
    for (const tag of nextTags) record[tag.key] = tag.value;
    await client.send(new TagResourceCommand({ ResourceArn: arn, TagsToAdd: record }));
  }
}

// ---------- Databases ----------

export async function listGlueDatabases(t: Target): Promise<GlueDatabaseItem[]> {
  const client = await glue(t);
  const items: GlueDatabaseItem[] = [];
  let nextToken: string | undefined;
  for (;;) {
    const res = await client.send(new GetDatabasesCommand(nextToken ? { NextToken: nextToken } : {}));
    for (const db of res.DatabaseList ?? []) {
      if (!db.Name) continue;
      items.push({
        name: db.Name,
        description: db.Description || undefined,
        locationUri: db.LocationUri || undefined,
        createdAt: iso(db.CreateTime),
      });
    }
    if (!res.NextToken) break;
    nextToken = res.NextToken;
  }
  const enriched = await Promise.all(
    items.map(async (db) => {
      const [tables, tags] = await Promise.all([
        listGlueTables(t, db.name).catch(() => []),
        readGlueTags(client, glueDatabaseArn(t.region, db.name)),
      ]);
      return { ...db, tableCount: tables.length, tags };
    }),
  );
  return enriched.sort((a, b) => a.name.localeCompare(b.name));
}

export async function countGlueDatabases(t: Target): Promise<number> {
  const client = await glue(t);
  const res = await client.send(new GetDatabasesCommand({}));
  return (res.DatabaseList ?? []).length;
}

export async function createGlueDatabase(
  t: Target,
  input: { name: string; description?: string; locationUri?: string; tags?: TagPair[] },
): Promise<GlueDatabaseItem> {
  const client = await glue(t);
  const name = input.name.trim();
  const tagsRecord: Record<string, string> = {};
  for (const tag of input.tags ?? []) {
    if (tag.key.trim()) tagsRecord[tag.key.trim()] = tag.value;
  }
  await client.send(
    new CreateDatabaseCommand({
      DatabaseInput: {
        Name: name,
        ...(input.description?.trim() ? { Description: input.description.trim() } : {}),
        ...(input.locationUri?.trim() ? { LocationUri: input.locationUri.trim() } : {}),
      },
      ...(Object.keys(tagsRecord).length ? { Tags: tagsRecord } : {}),
    }),
  );
  const res = await client.send(new GetDatabaseCommand({ Name: name }));
  return {
    name: res.Database?.Name ?? name,
    description: res.Database?.Description || undefined,
    locationUri: res.Database?.LocationUri || undefined,
    createdAt: iso(res.Database?.CreateTime),
    tableCount: 0,
    tags: await readGlueTags(client, glueDatabaseArn(t.region, name)),
  };
}

export async function updateGlueDatabase(
  t: Target,
  name: string,
  input: { description?: string; locationUri?: string; tags?: TagPair[] },
): Promise<GlueDatabaseItem> {
  const client = await glue(t);
  await client.send(
    new UpdateDatabaseCommand({
      Name: name,
      DatabaseInput: {
        Name: name,
        ...(input.description !== undefined ? { Description: input.description.trim() } : {}),
        ...(input.locationUri !== undefined && input.locationUri.trim()
          ? { LocationUri: input.locationUri.trim() }
          : {}),
      },
    }),
  );
  if (input.tags) {
    await syncGlueTags(client, glueDatabaseArn(t.region, name), input.tags);
  }
  const res = await client.send(new GetDatabaseCommand({ Name: name }));
  return {
    name: res.Database?.Name ?? name,
    description: res.Database?.Description || undefined,
    locationUri: res.Database?.LocationUri || undefined,
    createdAt: iso(res.Database?.CreateTime),
    tags: await readGlueTags(client, glueDatabaseArn(t.region, name)),
  };
}

export async function deleteGlueDatabase(t: Target, name: string): Promise<void> {
  const client = await glue(t);
  await client.send(new DeleteDatabaseCommand({ Name: name }));
}

// ---------- Tables & Partitions ----------

function toTableItem(tbl: Table, fallbackDb: string): GlueTableItem {
  const sd = tbl.StorageDescriptor;
  const params = tbl.Parameters ?? {};
  const serdeLib = sd?.SerdeInfo?.SerializationLibrary ?? "";
  let classification = params.classification || "unknown";
  if (classification === "unknown") {
    if (serdeLib.toLowerCase().includes("json")) classification = "json";
    else if (serdeLib.toLowerCase().includes("parquet")) classification = "parquet";
    else if (serdeLib.toLowerCase().includes("lazysimple")) classification = "csv";
  }

  return {
    name: tbl.Name ?? "",
    databaseName: tbl.DatabaseName ?? fallbackDb,
    tableType: tbl.TableType ?? "EXTERNAL_TABLE",
    classification,
    location: sd?.Location ?? "",
    inputFormat: sd?.InputFormat,
    outputFormat: sd?.OutputFormat,
    serdeLibrary: serdeLib || undefined,
    delimiter: sd?.SerdeInfo?.Parameters?.["field.delim"],
    columns: (sd?.Columns ?? []).map((c) => ({
      name: c.Name ?? "",
      type: c.Type ?? "string",
      comment: c.Comment || undefined,
    })),
    partitionKeys: (tbl.PartitionKeys ?? []).map((c) => ({
      name: c.Name ?? "",
      type: c.Type ?? "string",
      comment: c.Comment || undefined,
    })),
    updatedAt: iso(tbl.UpdateTime ?? tbl.CreateTime),
  };
}

export async function listGlueTables(t: Target, databaseName?: string): Promise<GlueTableItem[]> {
  const client = await glue(t);
  let dbNames: string[];
  if (databaseName?.trim()) {
    dbNames = [databaseName.trim()];
  } else {
    const dbRes = await client.send(new GetDatabasesCommand({}));
    dbNames = (dbRes.DatabaseList ?? []).map((d) => d.Name ?? "").filter(Boolean);
  }

  const perDb = await Promise.all(
    dbNames.map(async (dbName) => {
      const tables: GlueTableItem[] = [];
      let nextToken: string | undefined;
      try {
        for (;;) {
          const res = await client.send(
            new GetTablesCommand({ DatabaseName: dbName, ...(nextToken ? { NextToken: nextToken } : {}) }),
          );
          for (const tbl of res.TableList ?? []) {
            if (tbl.Name) tables.push(toTableItem(tbl, dbName));
          }
          if (!res.NextToken) break;
          nextToken = res.NextToken;
        }
      } catch {
        // ignore deleted db race
      }
      return tables;
    }),
  );

  return perDb
    .flat()
    .sort((a, b) => a.databaseName.localeCompare(b.databaseName) || a.name.localeCompare(b.name));
}

export async function countGlueTables(t: Target): Promise<number> {
  return (await listGlueTables(t)).length;
}

export async function getGlueTable(t: Target, databaseName: string, tableName: string): Promise<GlueTableDetails> {
  const client = await glue(t);
  let res;
  try {
    res = await client.send(new GetTableCommand({ DatabaseName: databaseName, Name: tableName }));
  } catch (err) {
    if ((err as { name?: string }).name === "EntityNotFoundException") {
      throw new HttpError(404, "EntityNotFoundException", `Table '${databaseName}.${tableName}' not found.`);
    }
    throw err;
  }
  const tbl = res.Table;
  if (!tbl) throw new HttpError(404, "EntityNotFoundException", `Table '${databaseName}.${tableName}' not found.`);

  const partRes = await client
    .send(new GetPartitionsCommand({ DatabaseName: databaseName, TableName: tableName }))
    .catch(() => null);

  const partitions: GluePartitionItem[] = (partRes?.Partitions ?? []).map((p) => ({
    values: p.Values ?? [],
    location: p.StorageDescriptor?.Location ?? "",
    createdAt: iso(p.CreationTime),
  }));

  const parameters = tbl.Parameters ?? {};
  // AWS Glue stores table-level key-value metadata in Table.Parameters (TagResource is database/crawler/job scoped).
  const tags: TagPair[] = Object.entries(parameters)
    .filter(([k]) => k !== "classification")
    .map(([key, value]) => ({ key, value: value ?? "" }))
    .sort((a, b) => a.key.localeCompare(b.key));

  return {
    ...toTableItem(tbl, databaseName),
    partitions,
    parameters,
    tags,
  };
}

export async function createGlueTable(
  t: Target,
  input: {
    databaseName: string;
    name: string;
    format: GlueTableFormat;
    delimiter?: string;
    location: string;
    columns: GlueColumnDef[];
    partitionKeys?: GlueColumnDef[];
    tags?: TagPair[];
  },
): Promise<GlueTableDetails> {
  const client = await glue(t);
  const serde = buildGlueSerdeConfig(input.format, input.delimiter);
  const location = input.location.trim().endsWith("/") ? input.location.trim() : `${input.location.trim()}/`;
  const partKeys = (input.partitionKeys ?? []).filter((p) => p.name.trim());

  const parameters: Record<string, string> = { classification: serde.classification };
  for (const tag of input.tags ?? []) {
    if (tag.key.trim() && tag.key.trim() !== "classification") {
      parameters[tag.key.trim()] = tag.value;
    }
  }

  await client.send(
    new CreateTableCommand({
      DatabaseName: input.databaseName.trim(),
      TableInput: {
        Name: input.name.trim(),
        TableType: "EXTERNAL_TABLE",
        Parameters: parameters,
        ...(partKeys.length
          ? {
              PartitionKeys: partKeys.map((p) => ({
                Name: p.name.trim(),
                Type: p.type.trim() || "string",
                ...(p.comment?.trim() ? { Comment: p.comment.trim() } : {}),
              })),
            }
          : {}),
        StorageDescriptor: {
          Location: location,
          InputFormat: serde.inputFormat,
          OutputFormat: serde.outputFormat,
          SerdeInfo: {
            SerializationLibrary: serde.serdeLibrary,
            Parameters: serde.serdeParams,
          },
          Columns: input.columns
            .filter((c) => c.name.trim())
            .map((c) => ({
              Name: c.name.trim(),
              Type: c.type.trim() || "string",
              ...(c.comment?.trim() ? { Comment: c.comment.trim() } : {}),
            })),
        },
      },
    }),
  );

  return getGlueTable(t, input.databaseName.trim(), input.name.trim());
}

export async function updateGlueTableTags(
  t: Target,
  databaseName: string,
  tableName: string,
  tags: TagPair[],
): Promise<GlueTableDetails> {
  const client = await glue(t);
  const existing = await client.send(new GetTableCommand({ DatabaseName: databaseName, Name: tableName }));
  const tbl = existing.Table;
  if (!tbl) throw new HttpError(404, "EntityNotFoundException", `Table '${databaseName}.${tableName}' not found.`);
  const nextParams: Record<string, string> = {};
  if (tbl.Parameters?.classification) nextParams.classification = tbl.Parameters.classification;
  for (const tag of tags) {
    if (tag.key.trim()) nextParams[tag.key.trim()] = tag.value;
  }
  await client.send(
    new UpdateTableCommand({
      DatabaseName: databaseName,
      TableInput: {
        Name: tbl.Name ?? tableName,
        Description: tbl.Description,
        Owner: tbl.Owner,
        TableType: tbl.TableType,
        StorageDescriptor: tbl.StorageDescriptor,
        PartitionKeys: tbl.PartitionKeys,
        Parameters: nextParams,
      },
    }),
  );
  return getGlueTable(t, databaseName, tableName);
}

export async function deleteGlueTable(t: Target, databaseName: string, tableName: string): Promise<void> {
  const client = await glue(t);
  await client.send(new DeleteTableCommand({ DatabaseName: databaseName, Name: tableName }));
}

export async function createGluePartition(
  t: Target,
  databaseName: string,
  tableName: string,
  input: { values: string[]; location: string },
): Promise<GlueTableDetails> {
  const client = await glue(t);
  const tblRes = await client.send(new GetTableCommand({ DatabaseName: databaseName, Name: tableName }));
  const sd = tblRes.Table?.StorageDescriptor;
  const partKeys = tblRes.Table?.PartitionKeys ?? [];
  if (partKeys.length === 0) {
    throw new HttpError(400, "ValidationException", `Table '${tableName}' has no partition keys defined.`);
  }
  if (input.values.length !== partKeys.length) {
    throw new HttpError(
      400,
      "ValidationException",
      `Expected ${partKeys.length} partition value(s) (${partKeys.map((k) => k.Name).join(", ")}).`,
    );
  }

  await client.send(
    new CreatePartitionCommand({
      DatabaseName: databaseName,
      TableName: tableName,
      PartitionInput: {
        Values: input.values.map((v) => v.trim()),
        StorageDescriptor: {
          Columns: sd?.Columns ?? [],
          Location: input.location.trim(),
          InputFormat: sd?.InputFormat,
          OutputFormat: sd?.OutputFormat,
          SerdeInfo: sd?.SerdeInfo,
        },
      },
    }),
  );
  return getGlueTable(t, databaseName, tableName);
}

export async function deleteGluePartition(
  t: Target,
  databaseName: string,
  tableName: string,
  values: string[],
): Promise<GlueTableDetails> {
  const client = await glue(t);
  await client.send(
    new DeletePartitionCommand({
      DatabaseName: databaseName,
      TableName: tableName,
      PartitionValues: values,
    }),
  );
  return getGlueTable(t, databaseName, tableName);
}

// ---------- Crawlers ----------

function toCrawlerItem(c: Crawler): GlueCrawlerItem {
  return {
    name: c.Name ?? "",
    role: c.Role ?? "",
    databaseName: c.DatabaseName ?? "",
    s3Targets: (c.Targets?.S3Targets ?? []).map((x) => x.Path ?? "").filter(Boolean),
    state: c.State ?? "READY",
    lastCrawlStatus: c.LastCrawl?.Status,
    lastCrawlTime: iso(c.LastCrawl?.StartTime),
    createdAt: iso(c.CreationTime),
  };
}

export async function listGlueCrawlers(t: Target): Promise<GlueCrawlerItem[]> {
  const client = await glue(t);
  const items: GlueCrawlerItem[] = [];
  let nextToken: string | undefined;
  for (;;) {
    const res = await client.send(new GetCrawlersCommand(nextToken ? { NextToken: nextToken } : {}));
    for (const c of res.Crawlers ?? []) {
      if (c.Name) items.push(toCrawlerItem(c));
    }
    if (!res.NextToken) break;
    nextToken = res.NextToken;
  }
  return items.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getGlueCrawler(t: Target, name: string): Promise<GlueCrawlerItem> {
  const client = await glue(t);
  const res = await client.send(new GetCrawlerCommand({ Name: name }));
  if (!res.Crawler) throw new HttpError(404, "EntityNotFoundException", `Crawler '${name}' not found.`);
  return toCrawlerItem(res.Crawler);
}

export async function createGlueCrawler(
  t: Target,
  input: { name: string; databaseName: string; s3Targets: string[]; roleArn?: string; description?: string },
): Promise<GlueCrawlerItem> {
  const client = await glue(t);
  const role = input.roleArn?.trim() || (await ensureGlueServiceRole(t));
  const name = input.name.trim();
  await client.send(
    new CreateCrawlerCommand({
      Name: name,
      Role: role,
      DatabaseName: input.databaseName.trim(),
      ...(input.description?.trim() ? { Description: input.description.trim() } : {}),
      Targets: {
        S3Targets: input.s3Targets.map((p) => ({ Path: p.trim() })).filter((x) => Boolean(x.Path)),
      },
    }),
  );
  return getGlueCrawler(t, name);
}

export async function startGlueCrawler(t: Target, name: string): Promise<GlueCrawlerItem> {
  const client = await glue(t);
  await client.send(new StartCrawlerCommand({ Name: name }));
  return getGlueCrawler(t, name);
}

export async function stopGlueCrawler(t: Target, name: string): Promise<GlueCrawlerItem> {
  const client = await glue(t);
  await client.send(new StopCrawlerCommand({ Name: name }));
  return getGlueCrawler(t, name);
}

export async function deleteGlueCrawler(t: Target, name: string): Promise<void> {
  const client = await glue(t);
  await client.send(new DeleteCrawlerCommand({ Name: name }));
}

// ---------- ETL Jobs ----------

export async function listGlueJobs(t: Target): Promise<GlueJobItem[]> {
  const client = await glue(t);
  const items: GlueJobItem[] = [];
  let nextToken: string | undefined;
  for (;;) {
    const res = await client.send(new GetJobsCommand(nextToken ? { NextToken: nextToken } : {}));
    for (const j of res.Jobs ?? []) {
      if (!j.Name) continue;
      items.push({
        name: j.Name,
        description: j.Description || undefined,
        role: j.Role ?? "",
        scriptLocation: j.Command?.ScriptLocation ?? "",
        glueVersion: j.GlueVersion ?? "6.0",
        workerType: j.WorkerType ?? "G.1X",
        numberOfWorkers: j.NumberOfWorkers ?? 10,
        createdAt: iso(j.CreatedOn),
      });
    }
    if (!res.NextToken) break;
    nextToken = res.NextToken;
  }
  return items.sort((a, b) => a.name.localeCompare(b.name));
}

export async function createGlueJob(
  t: Target,
  input: {
    name: string;
    description?: string;
    scriptLocation: string;
    roleArn?: string;
    workerType?: "Standard" | "G.1X" | "G.2X";
    numberOfWorkers?: number;
  },
): Promise<{ name: string }> {
  const client = await glue(t);
  const role = input.roleArn?.trim() || (await ensureGlueServiceRole(t));
  const name = input.name.trim();
  await client.send(
    new CreateJobCommand({
      Name: name,
      ...(input.description?.trim() ? { Description: input.description.trim() } : {}),
      Role: role,
      GlueVersion: "4.0",
      WorkerType: input.workerType ?? "G.1X",
      NumberOfWorkers: input.numberOfWorkers ?? 2,
      Command: {
        Name: "glueetl",
        ScriptLocation: input.scriptLocation.trim(),
        PythonVersion: "3",
      },
    }),
  );
  return { name };
}

export async function startGlueJobRun(t: Target, jobName: string): Promise<{ jobRunId: string }> {
  const client = await glue(t);
  const res = await client.send(new StartJobRunCommand({ JobName: jobName }));
  return { jobRunId: res.JobRunId ?? "" };
}

export async function listGlueJobRuns(t: Target, jobName: string): Promise<GlueJobRunItem[]> {
  const client = await glue(t);
  const res = await client.send(new GetJobRunsCommand({ JobName: jobName, MaxResults: 25 }));
  return (res.JobRuns ?? []).map((r) => ({
    id: r.Id ?? "",
    jobName: r.JobName ?? jobName,
    state: r.JobRunState ?? "STARTING",
    startedOn: iso(r.StartedOn),
    executionTimeSeconds: r.ExecutionTime ?? 0,
    errorMessage: r.ErrorMessage || undefined,
  }));
}

export async function deleteGlueJob(t: Target, jobName: string): Promise<void> {
  const client = await glue(t);
  await client.send(new DeleteJobCommand({ JobName: jobName }));
}

// ---------- 1-Click Sample Data Lake Seeder ----------

export async function seedSampleDataLake(t: Target): Promise<{
  bucket: string;
  database: string;
  tables: string[];
  outputLocation: string;
}> {
  const [s3, glueClient, athenaClient] = await Promise.all([
    getClient("s3", t.port, t.region),
    glue(t),
    getClient("athena", t.port, t.region),
  ]);

  // 1. Ensure demo S3 bucket exists
  try {
    await s3.send(new HeadBucketCommand({ Bucket: DEMO_LAKE_BUCKET }));
  } catch {
    await s3.send(new CreateBucketCommand({ Bucket: DEMO_LAKE_BUCKET }));
  }

  // 2. Upload real CSV & JSONL datasets
  const ordersCsv = [
    "1,Ada Lovelace,120.50,paid",
    "2,Grace Hopper,250.00,paid",
    "3,Ada Lovelace,79.50,shipped",
    "4,Alan Turing,199.00,paid",
  ].join("\n") + "\n";

  const eventsJson = [
    JSON.stringify({ id: 101, kind: "login", username: "ada" }),
    JSON.stringify({ id: 102, kind: "purchase", username: "grace" }),
    JSON.stringify({ id: 103, kind: "purchase", username: "ada" }),
  ].join("\n") + "\n";

  await Promise.all([
    s3.send(new PutObjectCommand({ Bucket: DEMO_LAKE_BUCKET, Key: "orders/orders.csv", Body: ordersCsv })),
    s3.send(new PutObjectCommand({ Bucket: DEMO_LAKE_BUCKET, Key: "events/events.json", Body: eventsJson })),
  ]);

  // 3. Ensure Glue database exists
  try {
    await glueClient.send(new GetDatabaseCommand({ Name: DEMO_LAKE_DB }));
  } catch {
    await glueClient.send(
      new CreateDatabaseCommand({
        DatabaseInput: {
          Name: DEMO_LAKE_DB,
          Description: "Sample S3 data lake seeded by Port9297 (CSV orders + JSON events)",
          LocationUri: `s3://${DEMO_LAKE_BUCKET}/`,
        },
      }),
    );
  }

  // 4. Upsert orders (CSV) and events (JSON) tables
  const upsertTable = async (
    tableName: string,
    format: GlueTableFormat,
    location: string,
    columns: GlueColumnDef[],
  ) => {
    const serde = buildGlueSerdeConfig(format);
    const tableInput = {
      Name: tableName,
      TableType: "EXTERNAL_TABLE",
      Parameters: { classification: serde.classification },
      StorageDescriptor: {
        Location: location,
        InputFormat: serde.inputFormat,
        OutputFormat: serde.outputFormat,
        SerdeInfo: { SerializationLibrary: serde.serdeLibrary, Parameters: serde.serdeParams },
        Columns: columns.map((c) => ({ Name: c.name, Type: c.type })),
      },
    };
    try {
      await glueClient.send(new GetTableCommand({ DatabaseName: DEMO_LAKE_DB, Name: tableName }));
      await glueClient.send(new UpdateTableCommand({ DatabaseName: DEMO_LAKE_DB, TableInput: tableInput }));
    } catch {
      await glueClient.send(new CreateTableCommand({ DatabaseName: DEMO_LAKE_DB, TableInput: tableInput }));
    }
  };

  await Promise.all([
    upsertTable("orders", "csv", `s3://${DEMO_LAKE_BUCKET}/orders/`, [
      { name: "order_id", type: "int" },
      { name: "customer", type: "string" },
      { name: "amount", type: "double" },
      { name: "status", type: "string" },
    ]),
    upsertTable("events", "json", `s3://${DEMO_LAKE_BUCKET}/events/`, [
      { name: "id", type: "int" },
      { name: "kind", type: "string" },
      { name: "username", type: "string" },
    ]),
  ]);

  // 5. Point Athena primary workgroup output location to the demo bucket
  const outputLocation = `s3://${DEMO_LAKE_BUCKET}/athena-results/`;
  await athenaClient
    .send(
      new UpdateWorkGroupCommand({
        WorkGroup: "primary",
        ConfigurationUpdates: {
          ResultConfigurationUpdates: { OutputLocation: outputLocation },
        },
      }),
    )
    .catch(() => {});

  return {
    bucket: DEMO_LAKE_BUCKET,
    database: DEMO_LAKE_DB,
    tables: ["orders", "events"],
    outputLocation,
  };
}
