import "server-only";
import {
  BatchGetNamedQueryCommand,
  BatchGetQueryExecutionCommand,
  CreateNamedQueryCommand,
  CreatePreparedStatementCommand,
  CreateWorkGroupCommand,
  DeleteNamedQueryCommand,
  DeletePreparedStatementCommand,
  DeleteWorkGroupCommand,
  GetPreparedStatementCommand,
  GetQueryExecutionCommand,
  GetQueryResultsCommand,
  GetWorkGroupCommand,
  ListDataCatalogsCommand,
  ListDatabasesCommand,
  ListNamedQueriesCommand,
  ListPreparedStatementsCommand,
  ListQueryExecutionsCommand,
  ListTableMetadataCommand,
  ListTagsForResourceCommand,
  ListWorkGroupsCommand,
  StartQueryExecutionCommand,
  StopQueryExecutionCommand,
  TagResourceCommand,
  UntagResourceCommand,
  UpdateWorkGroupCommand,
  type AthenaClient,
  type QueryExecution,
  type WorkGroup,
} from "@aws-sdk/client-athena";
import { CreateBucketCommand, HeadBucketCommand } from "@aws-sdk/client-s3";
import {
  parseAthenaResultSet,
  type AthenaNamedQueryItem,
  type AthenaParsedResult,
  type AthenaPreparedStatementItem,
  type AthenaQueryExecutionItem,
  type AthenaWorkGroupItem,
  type TagPair,
} from "@/lib/athena-glue";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";

type Target = { port: number; region: string };

const athena = (t: Target): Promise<AthenaClient> => getClient("athena", t.port, t.region);
const iso = (d?: Date) => (d ? d.toISOString() : undefined);

export const DEFAULT_RESULTS_BUCKET = "port9297-athena-results";

export function athenaWorkGroupArn(region: string, name: string): string {
  return `arn:aws:athena:${region}:000000000000:workgroup/${name}`;
}

async function readTags(client: AthenaClient, arn: string): Promise<TagPair[]> {
  try {
    const res = await client.send(new ListTagsForResourceCommand({ ResourceARN: arn }));
    return (res.Tags ?? [])
      .filter((t) => Boolean(t.Key))
      .map((t) => ({ key: t.Key!, value: t.Value ?? "" }))
      .sort((a, b) => a.key.localeCompare(b.key));
  } catch {
    return [];
  }
}

async function syncTags(client: AthenaClient, arn: string, nextTags: TagPair[]): Promise<void> {
  const existing = await readTags(client, arn);
  const nextKeys = new Set(nextTags.map((t) => t.key));
  const toRemove = existing.filter((t) => !nextKeys.has(t.key)).map((t) => t.key);
  if (toRemove.length > 0) {
    await client.send(new UntagResourceCommand({ ResourceARN: arn, TagKeys: toRemove }));
  }
  if (nextTags.length > 0) {
    await client.send(
      new TagResourceCommand({
        ResourceARN: arn,
        Tags: nextTags.map((t) => ({ Key: t.key, Value: t.value })),
      }),
    );
  }
}

function toWorkGroupItem(wg: WorkGroup, tags?: TagPair[]): AthenaWorkGroupItem {
  return {
    name: wg.Name ?? "",
    state: wg.State ?? "ENABLED",
    description: wg.Description || undefined,
    outputLocation: wg.Configuration?.ResultConfiguration?.OutputLocation || undefined,
    enforceWorkGroupConfiguration: Boolean(wg.Configuration?.EnforceWorkGroupConfiguration),
    publishCloudWatchMetricsEnabled: Boolean(wg.Configuration?.PublishCloudWatchMetricsEnabled),
    engineVersion:
      wg.Configuration?.EngineVersion?.EffectiveEngineVersion ??
      wg.Configuration?.EngineVersion?.SelectedEngineVersion ??
      "AUTO",
    createdAt: iso(wg.CreationTime),
    tags,
  };
}

// ---------- WorkGroups ----------

export async function listWorkGroups(t: Target): Promise<AthenaWorkGroupItem[]> {
  const client = await athena(t);
  const names: string[] = [];
  let nextToken: string | undefined;
  for (;;) {
    const res = await client.send(new ListWorkGroupsCommand(nextToken ? { NextToken: nextToken } : {}));
    for (const wg of res.WorkGroups ?? []) {
      if (wg.Name) names.push(wg.Name);
    }
    if (!res.NextToken) break;
    nextToken = res.NextToken;
  }
  const detailed = await Promise.all(names.map((n) => getWorkGroup(t, n).catch(() => null)));
  return detailed
    .filter((x): x is AthenaWorkGroupItem => x !== null)
    .sort((a, b) => (a.name === "primary" ? -1 : b.name === "primary" ? 1 : a.name.localeCompare(b.name)));
}

export async function countWorkGroups(t: Target): Promise<number> {
  const client = await athena(t);
  const res = await client.send(new ListWorkGroupsCommand({}));
  return (res.WorkGroups ?? []).length;
}

export async function getWorkGroup(t: Target, name: string): Promise<AthenaWorkGroupItem> {
  const client = await athena(t);
  const res = await client.send(new GetWorkGroupCommand({ WorkGroup: name }));
  if (!res.WorkGroup) throw new HttpError(404, "InvalidRequestException", `Workgroup '${name}' not found.`);
  const tags = await readTags(client, athenaWorkGroupArn(t.region, name));
  return toWorkGroupItem(res.WorkGroup, tags);
}

export async function createWorkGroup(
  t: Target,
  input: {
    name: string;
    description?: string;
    outputLocation?: string;
    enforceWorkGroupConfiguration?: boolean;
    publishCloudWatchMetricsEnabled?: boolean;
    tags?: TagPair[];
  },
): Promise<AthenaWorkGroupItem> {
  const client = await athena(t);
  const name = input.name.trim();
  await client.send(
    new CreateWorkGroupCommand({
      Name: name,
      ...(input.description?.trim() ? { Description: input.description.trim() } : {}),
      Configuration: {
        ...(input.outputLocation?.trim()
          ? { ResultConfiguration: { OutputLocation: input.outputLocation.trim() } }
          : {}),
        EnforceWorkGroupConfiguration: Boolean(input.enforceWorkGroupConfiguration),
        PublishCloudWatchMetricsEnabled: input.publishCloudWatchMetricsEnabled !== false,
      },
      ...(input.tags?.length
        ? { Tags: input.tags.map((tag) => ({ Key: tag.key, Value: tag.value })) }
        : {}),
    }),
  );
  return getWorkGroup(t, name);
}

export async function updateWorkGroup(
  t: Target,
  name: string,
  input: {
    description?: string;
    state?: "ENABLED" | "DISABLED";
    outputLocation?: string;
    enforceWorkGroupConfiguration?: boolean;
    publishCloudWatchMetricsEnabled?: boolean;
  },
): Promise<AthenaWorkGroupItem> {
  const client = await athena(t);
  await client.send(
    new UpdateWorkGroupCommand({
      WorkGroup: name,
      ...(input.description !== undefined ? { Description: input.description.trim() } : {}),
      ...(input.state ? { State: input.state } : {}),
      ConfigurationUpdates: {
        ...(input.outputLocation !== undefined
          ? input.outputLocation.trim()
            ? { ResultConfigurationUpdates: { OutputLocation: input.outputLocation.trim() } }
            : { ResultConfigurationUpdates: { RemoveOutputLocation: true } }
          : {}),
        ...(input.enforceWorkGroupConfiguration !== undefined
          ? { EnforceWorkGroupConfiguration: input.enforceWorkGroupConfiguration }
          : {}),
        ...(input.publishCloudWatchMetricsEnabled !== undefined
          ? { PublishCloudWatchMetricsEnabled: input.publishCloudWatchMetricsEnabled }
          : {}),
      },
    }),
  );
  return getWorkGroup(t, name);
}

export async function updateWorkGroupTags(t: Target, name: string, tags: TagPair[]): Promise<AthenaWorkGroupItem> {
  const client = await athena(t);
  await syncTags(client, athenaWorkGroupArn(t.region, name), tags);
  return getWorkGroup(t, name);
}

export async function deleteWorkGroup(t: Target, name: string): Promise<void> {
  const client = await athena(t);
  await client.send(new DeleteWorkGroupCommand({ WorkGroup: name, RecursiveDeleteOption: true }));
}

// ---------- Data Catalog Schema Browser ----------

export async function listDataCatalogs(t: Target): Promise<{ name: string; type: string }[]> {
  const client = await athena(t);
  const res = await client.send(new ListDataCatalogsCommand({}));
  return (res.DataCatalogsSummary ?? [])
    .filter((c) => Boolean(c.CatalogName))
    .map((c) => ({ name: c.CatalogName!, type: c.Type ?? "GLUE" }));
}

export async function listCatalogSchema(
  t: Target,
  catalogName = "AwsDataCatalog",
  databaseName?: string,
): Promise<{
  catalogs: { name: string; type: string }[];
  databases: { name: string; description?: string }[];
  activeDatabase: string;
  tables: { name: string; tableType: string; columns: { name: string; type: string }[] }[];
}> {
  const client = await athena(t);
  const [catalogs, dbRes] = await Promise.all([
    listDataCatalogs(t).catch(() => [{ name: "AwsDataCatalog", type: "GLUE" }]),
    client.send(new ListDatabasesCommand({ CatalogName: catalogName })).catch(() => null),
  ]);

  const databases = (dbRes?.DatabaseList ?? [])
    .filter((d) => Boolean(d.Name))
    .map((d) => ({ name: d.Name!, description: d.Description || undefined }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const activeDatabase =
    databaseName && databases.some((d) => d.name === databaseName)
      ? databaseName
      : databases.find((d) => d.name === "sample_lake")?.name ?? databases[0]?.name ?? "default";

  let tables: { name: string; tableType: string; columns: { name: string; type: string }[] }[] = [];
  try {
    const tblRes = await client.send(
      new ListTableMetadataCommand({ CatalogName: catalogName, DatabaseName: activeDatabase }),
    );
    tables = (tblRes.TableMetadataList ?? [])
      .filter((tm) => Boolean(tm.Name))
      .map((tm) => ({
        name: tm.Name!,
        tableType: tm.TableType ?? "EXTERNAL_TABLE",
        columns: (tm.Columns ?? []).map((c) => ({ name: c.Name ?? "", type: c.Type ?? "string" })),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    tables = [];
  }

  return { catalogs, databases, activeDatabase, tables };
}

// ---------- Query Execution ----------

function toQueryExecutionItem(q: QueryExecution): AthenaQueryExecutionItem {
  return {
    id: q.QueryExecutionId ?? "",
    query: q.Query ?? "",
    workGroup: q.WorkGroup ?? "primary",
    database: q.QueryExecutionContext?.Database || undefined,
    catalog: q.QueryExecutionContext?.Catalog || undefined,
    statementType: q.StatementType,
    state: q.Status?.State ?? "QUEUED",
    stateChangeReason: q.Status?.StateChangeReason || undefined,
    outputLocation: q.ResultConfiguration?.OutputLocation || undefined,
    submittedAt: iso(q.Status?.SubmissionDateTime),
    completedAt: iso(q.Status?.CompletionDateTime),
    dataScannedBytes: q.Statistics?.DataScannedInBytes ?? 0,
    engineExecutionTimeMs: q.Statistics?.EngineExecutionTimeInMillis ?? 0,
    totalExecutionTimeMs: q.Statistics?.TotalExecutionTimeInMillis ?? 0,
  };
}

async function ensureDefaultResultsLocation(t: Target, workGroupName: string): Promise<string | undefined> {
  const client = await athena(t);
  try {
    const wg = await client.send(new GetWorkGroupCommand({ WorkGroup: workGroupName }));
    const existing = wg.WorkGroup?.Configuration?.ResultConfiguration?.OutputLocation;
    if (existing) return undefined; // workgroup already has an OutputLocation
  } catch {
    // fallback below
  }

  const s3 = await getClient("s3", t.port, t.region);
  try {
    await s3.send(new HeadBucketCommand({ Bucket: DEFAULT_RESULTS_BUCKET }));
  } catch {
    await s3.send(new CreateBucketCommand({ Bucket: DEFAULT_RESULTS_BUCKET }));
  }
  return `s3://${DEFAULT_RESULTS_BUCKET}/queries/`;
}

async function fetchQueryResults(client: AthenaClient, queryExecutionId: string): Promise<AthenaParsedResult> {
  const res = await client.send(new GetQueryResultsCommand({ QueryExecutionId: queryExecutionId, MaxResults: 250 }));
  const columns = (res.ResultSet?.ResultSetMetadata?.ColumnInfo ?? []).map((c) => ({
    name: c.Label || c.Name || "",
    type: c.Type ?? "varchar",
  }));
  const rawRows = (res.ResultSet?.Rows ?? []).map((row) =>
    (row.Data ?? []).map((cell) => (cell.VarCharValue !== undefined ? cell.VarCharValue : null)),
  );
  const parsed = parseAthenaResultSet({ columns, rawRows });
  return {
    columns: parsed.columns,
    rows: parsed.rows,
    updateCount: res.UpdateCount,
  };
}

export async function runAthenaQuery(
  t: Target,
  input: {
    queryString: string;
    database?: string;
    catalog?: string;
    workGroup?: string;
    outputLocation?: string;
    wait?: boolean;
  },
): Promise<{ execution: AthenaQueryExecutionItem; results: AthenaParsedResult | null }> {
  const client = await athena(t);
  const workGroup = input.workGroup?.trim() || "primary";
  const outputLocation =
    input.outputLocation?.trim() || (await ensureDefaultResultsLocation(t, workGroup));

  const start = await client.send(
    new StartQueryExecutionCommand({
      QueryString: input.queryString.trim(),
      WorkGroup: workGroup,
      QueryExecutionContext: {
        Catalog: input.catalog?.trim() || "AwsDataCatalog",
        ...(input.database?.trim() ? { Database: input.database.trim() } : {}),
      },
      ...(outputLocation ? { ResultConfiguration: { OutputLocation: outputLocation } } : {}),
    }),
  );

  const id = start.QueryExecutionId;
  if (!id) throw new HttpError(500, "InternalError", "Athena did not return a QueryExecutionId.");

  const wait = input.wait !== false;
  let exec = await client.send(new GetQueryExecutionCommand({ QueryExecutionId: id }));
  if (wait) {
    const deadline = Date.now() + 15_000;
    while (
      exec.QueryExecution?.Status?.State !== "SUCCEEDED" &&
      exec.QueryExecution?.Status?.State !== "FAILED" &&
      exec.QueryExecution?.Status?.State !== "CANCELLED" &&
      Date.now() < deadline
    ) {
      await new Promise((r) => setTimeout(r, 200));
      exec = await client.send(new GetQueryExecutionCommand({ QueryExecutionId: id }));
    }
  }

  const execution = toQueryExecutionItem(exec.QueryExecution ?? { QueryExecutionId: id });
  let results: AthenaParsedResult | null = null;
  if (execution.state === "SUCCEEDED") {
    results = await fetchQueryResults(client, id).catch(() => null);
  }
  return { execution, results };
}

export async function getAthenaQueryExecution(
  t: Target,
  id: string,
): Promise<{ execution: AthenaQueryExecutionItem; results: AthenaParsedResult | null }> {
  const client = await athena(t);
  const exec = await client.send(new GetQueryExecutionCommand({ QueryExecutionId: id }));
  if (!exec.QueryExecution) {
    throw new HttpError(404, "InvalidRequestException", `Query execution '${id}' not found.`);
  }
  const execution = toQueryExecutionItem(exec.QueryExecution);
  const results =
    execution.state === "SUCCEEDED" ? await fetchQueryResults(client, id).catch(() => null) : null;
  return { execution, results };
}

export async function stopAthenaQueryExecution(t: Target, id: string): Promise<void> {
  const client = await athena(t);
  await client.send(new StopQueryExecutionCommand({ QueryExecutionId: id }));
}

export async function listAthenaQueryExecutions(
  t: Target,
  workGroup = "primary",
): Promise<AthenaQueryExecutionItem[]> {
  const client = await athena(t);
  const listRes = await client.send(
    new ListQueryExecutionsCommand({ WorkGroup: workGroup, MaxResults: 50 }),
  );
  const ids = listRes.QueryExecutionIds ?? [];
  if (ids.length === 0) return [];

  const batchRes = await client.send(new BatchGetQueryExecutionCommand({ QueryExecutionIds: ids }));
  return (batchRes.QueryExecutions ?? [])
    .map(toQueryExecutionItem)
    .sort((a, b) => (b.submittedAt ?? "").localeCompare(a.submittedAt ?? ""));
}

// ---------- Saved Queries & Prepared Statements ----------

export async function listNamedQueries(t: Target, workGroup = "primary"): Promise<AthenaNamedQueryItem[]> {
  const client = await athena(t);
  const listRes = await client.send(new ListNamedQueriesCommand({ WorkGroup: workGroup, MaxResults: 50 }));
  const ids = listRes.NamedQueryIds ?? [];
  if (ids.length === 0) return [];
  const batchRes = await client.send(new BatchGetNamedQueryCommand({ NamedQueryIds: ids }));
  return (batchRes.NamedQueries ?? [])
    .filter((q) => Boolean(q.NamedQueryId))
    .map((q) => ({
      id: q.NamedQueryId!,
      name: q.Name ?? "",
      description: q.Description || undefined,
      database: q.Database ?? "default",
      workGroup: q.WorkGroup ?? workGroup,
      queryString: q.QueryString ?? "",
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createNamedQuery(
  t: Target,
  input: { name: string; description?: string; database: string; workGroup?: string; queryString: string },
): Promise<{ id: string }> {
  const client = await athena(t);
  const res = await client.send(
    new CreateNamedQueryCommand({
      Name: input.name.trim(),
      ...(input.description?.trim() ? { Description: input.description.trim() } : {}),
      Database: input.database.trim() || "default",
      WorkGroup: input.workGroup?.trim() || "primary",
      QueryString: input.queryString.trim(),
    }),
  );
  return { id: res.NamedQueryId ?? "" };
}

export async function deleteNamedQuery(t: Target, id: string): Promise<void> {
  const client = await athena(t);
  await client.send(new DeleteNamedQueryCommand({ NamedQueryId: id }));
}

export async function listPreparedStatements(
  t: Target,
  workGroup = "primary",
): Promise<AthenaPreparedStatementItem[]> {
  const client = await athena(t);
  const listRes = await client.send(
    new ListPreparedStatementsCommand({ WorkGroup: workGroup, MaxResults: 50 }),
  );
  const names = (listRes.PreparedStatements ?? []).map((p) => p.StatementName ?? "").filter(Boolean);
  const items = await Promise.all(
    names.map(async (name): Promise<AthenaPreparedStatementItem | null> => {
      try {
        const res = await client.send(
          new GetPreparedStatementCommand({ StatementName: name, WorkGroup: workGroup }),
        );
        const ps = res.PreparedStatement;
        if (!ps?.StatementName) return null;
        return {
          name: ps.StatementName,
          workGroup: ps.WorkGroupName ?? workGroup,
          queryStatement: ps.QueryStatement ?? "",
          description: ps.Description || undefined,
          lastModifiedAt: iso(ps.LastModifiedTime),
        };
      } catch {
        return null;
      }
    }),
  );
  return items
    .filter((x): x is AthenaPreparedStatementItem => x !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createPreparedStatement(
  t: Target,
  input: { name: string; workGroup?: string; queryStatement: string; description?: string },
): Promise<void> {
  const client = await athena(t);
  await client.send(
    new CreatePreparedStatementCommand({
      StatementName: input.name.trim(),
      WorkGroup: input.workGroup?.trim() || "primary",
      QueryStatement: input.queryStatement.trim(),
      ...(input.description?.trim() ? { Description: input.description.trim() } : {}),
    }),
  );
}

export async function deletePreparedStatement(t: Target, name: string, workGroup = "primary"): Promise<void> {
  const client = await athena(t);
  await client.send(new DeletePreparedStatementCommand({ StatementName: name, WorkGroup: workGroup }));
}
