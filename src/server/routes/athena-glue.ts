import "server-only";
import {
  athenaQueryFormError,
  athenaWorkGroupFormError,
  glueCrawlerFormError,
  glueIdentifierError,
  glueJobFormError,
  glueTableFormError,
  type GlueColumnDef,
  type GlueTableFormat,
  type TagPair,
} from "@/lib/athena-glue";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj } from "@/server/routes/sqs";
import {
  createNamedQuery,
  createPreparedStatement,
  createWorkGroup,
  deleteNamedQuery,
  deletePreparedStatement,
  deleteWorkGroup,
  getAthenaQueryExecution,
  getWorkGroup,
  listAthenaQueryExecutions,
  listCatalogSchema,
  listNamedQueries,
  listPreparedStatements,
  listWorkGroups,
  runAthenaQuery,
  stopAthenaQueryExecution,
  updateWorkGroup,
  updateWorkGroupTags,
} from "@/server/services/athena";
import {
  createGlueCrawler,
  createGlueDatabase,
  createGlueJob,
  createGluePartition,
  createGlueTable,
  deleteGlueCrawler,
  deleteGlueDatabase,
  deleteGlueJob,
  deleteGluePartition,
  deleteGlueTable,
  getGlueTable,
  listGlueCrawlers,
  listGlueDatabases,
  listGlueJobRuns,
  listGlueJobs,
  listGlueTables,
  seedSampleDataLake,
  startGlueCrawler,
  startGlueJobRun,
  stopGlueCrawler,
  updateGlueDatabase,
  updateGlueTableTags,
} from "@/server/services/glue";
import { listRoles } from "@/server/services/iam";
import { listBuckets } from "@/server/services/s3";

const bad = (m: string) => new HttpError(400, "ValidationException", m);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const rawStr = (v: unknown) => (typeof v === "string" ? v : "");
const need = (v: string, label: string) => {
  if (!v) throw bad(`Specify ${label}.`);
  return v;
};
const check = (problem: string | null) => {
  if (problem) throw bad(problem);
};
const tagsOf = (v: unknown): TagPair[] =>
  (Array.isArray(v) ? v : [])
    .map((x) => ({ key: str(obj(x).key), value: typeof obj(x).value === "string" ? (obj(x).value as string) : "" }))
    .filter((t) => Boolean(t.key));
const colsOf = (v: unknown): GlueColumnDef[] =>
  (Array.isArray(v) ? v : [])
    .map((x) => {
      const xo = obj(x);
      return {
        name: str(xo.name),
        type: str(xo.type) || "string",
        comment: str(xo.comment) || undefined,
      };
    })
    .filter((c) => Boolean(c.name));

const VALID_FORMATS = new Set<string>(["csv", "tsv", "json", "parquet"]);

// ---------- Athena Routes ----------

export const athenaSchemaGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const catalog = str(url.searchParams.get("catalog")) || "AwsDataCatalog";
  const database = str(url.searchParams.get("database")) || undefined;

  const [workGroups, schema, buckets] = await Promise.all([
    listWorkGroups(t).catch(() => []),
    listCatalogSchema(t, catalog, database),
    listBuckets(t).catch(() => []),
  ]);
  return Response.json({
    workGroups,
    ...schema,
    buckets: buckets.map((b) => ({ name: b.name })),
  });
});

export const athenaSchemaPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  if (str(b.kind) === "seed-demo") {
    return Response.json(await seedSampleDataLake(t), { status: 201 });
  }
  throw bad("Unknown Athena schema action.");
});

export const athenaQueriesGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const id = str(url.searchParams.get("id"));
  if (id) return Response.json(await getAthenaQueryExecution(t, id));
  const workGroup = str(url.searchParams.get("workGroup")) || "primary";
  return Response.json(await listAthenaQueryExecutions(t, workGroup));
});

export const athenaQueriesPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const kind = str(b.kind) || "run";
  if (kind === "stop") {
    const id = need(str(b.id), "a query execution ID");
    await stopAthenaQueryExecution(t, id);
    return Response.json({ stopped: true });
  }
  const queryString = rawStr(b.queryString);
  check(athenaQueryFormError({ queryString }));
  return Response.json(
    await runAthenaQuery(t, {
      queryString,
      database: str(b.database) || undefined,
      catalog: str(b.catalog) || "AwsDataCatalog",
      workGroup: str(b.workGroup) || "primary",
      outputLocation: str(b.outputLocation) || undefined,
      wait: b.wait !== false,
    }),
  );
});

export const athenaSavedQueriesGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const workGroup = str(url.searchParams.get("workGroup")) || "primary";
  const [namedQueries, preparedStatements] = await Promise.all([
    listNamedQueries(t, workGroup).catch(() => []),
    listPreparedStatements(t, workGroup).catch(() => []),
  ]);
  return Response.json({ namedQueries, preparedStatements });
});

export const athenaSavedQueriesPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const kind = str(b.kind) || "named";
  const workGroup = str(b.workGroup) || "primary";

  if (kind === "prepared") {
    const name = need(str(b.name), "a prepared statement name");
    const queryStatement = need(rawStr(b.queryStatement).trim(), "a SQL statement");
    await createPreparedStatement(t, {
      name,
      workGroup,
      queryStatement,
      description: str(b.description) || undefined,
    });
    return Response.json({ created: true }, { status: 201 });
  }

  const name = need(str(b.name), "a saved query name");
  const queryString = need(rawStr(b.queryString).trim(), "a SQL query");
  const database = str(b.database) || "default";
  return Response.json(
    await createNamedQuery(t, {
      name,
      description: str(b.description) || undefined,
      database,
      workGroup,
      queryString,
    }),
    { status: 201 },
  );
});

export const athenaSavedQueriesDELETE = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const kind = str(url.searchParams.get("kind")) || "named";
  if (kind === "prepared") {
    const name = need(str(url.searchParams.get("name")), "a prepared statement name");
    const workGroup = str(url.searchParams.get("workGroup")) || "primary";
    await deletePreparedStatement(t, name, workGroup);
    return Response.json({ deleted: true });
  }
  const id = need(str(url.searchParams.get("id")), "a saved query ID");
  await deleteNamedQuery(t, id);
  return Response.json({ deleted: true });
});

export const athenaWorkGroupsGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  if (url.searchParams.get("options") === "1") {
    const buckets = await listBuckets(t).catch(() => []);
    return Response.json({ buckets: buckets.map((b) => ({ name: b.name })) });
  }
  const name = str(url.searchParams.get("name"));
  if (name) return Response.json(await getWorkGroup(t, name));
  return Response.json(await listWorkGroups(t));
});

export const athenaWorkGroupsPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const name = str(b.name);
  const outputLocation = str(b.outputLocation) || undefined;
  check(athenaWorkGroupFormError({ name, outputLocation }));
  return Response.json(
    await createWorkGroup(t, {
      name,
      description: str(b.description) || undefined,
      outputLocation,
      enforceWorkGroupConfiguration: b.enforceWorkGroupConfiguration === true,
      publishCloudWatchMetricsEnabled: b.publishCloudWatchMetricsEnabled !== false,
      tags: tagsOf(b.tags),
    }),
    { status: 201 },
  );
});

export const athenaWorkGroupsPATCH = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const name = need(str(b.name), "a workgroup name");
  const kind = str(b.kind) || "update";
  if (kind === "tags") {
    return Response.json(await updateWorkGroupTags(t, name, tagsOf(b.tags)));
  }
  const outputLocation = typeof b.outputLocation === "string" ? b.outputLocation.trim() : undefined;
  check(athenaWorkGroupFormError({ name, outputLocation }));
  const stateRaw = str(b.state);
  const state = stateRaw === "ENABLED" || stateRaw === "DISABLED" ? stateRaw : undefined;
  return Response.json(
    await updateWorkGroup(t, name, {
      description: typeof b.description === "string" ? b.description : undefined,
      state,
      outputLocation,
      enforceWorkGroupConfiguration:
        typeof b.enforceWorkGroupConfiguration === "boolean" ? b.enforceWorkGroupConfiguration : undefined,
      publishCloudWatchMetricsEnabled:
        typeof b.publishCloudWatchMetricsEnabled === "boolean" ? b.publishCloudWatchMetricsEnabled : undefined,
    }),
  );
});

export const athenaWorkGroupsDELETE = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const name = need(str(url.searchParams.get("name")), "a workgroup name");
  await deleteWorkGroup(t, name);
  return Response.json({ deleted: true });
});

// ---------- Glue Routes ----------

export const glueDashboardGET = route(async (request) => {
  const t = targetOf(request);
  const [databases, tables, crawlers, jobs] = await Promise.all([
    listGlueDatabases(t).catch(() => []),
    listGlueTables(t).catch(() => []),
    listGlueCrawlers(t).catch(() => []),
    listGlueJobs(t).catch(() => []),
  ]);
  return Response.json({
    counts: {
      databases: databases.length,
      tables: tables.length,
      crawlers: crawlers.length,
      jobs: jobs.length,
    },
    databases: databases.slice(0, 10),
    tables: tables.slice(0, 10),
    crawlers: crawlers.slice(0, 10),
  });
});

export const glueDashboardPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  if (str(b.kind) === "seed-demo") {
    return Response.json(await seedSampleDataLake(t), { status: 201 });
  }
  throw bad("Unknown Glue dashboard action.");
});

export const glueDatabasesGET = route(async (request) => {
  const t = targetOf(request);
  return Response.json(await listGlueDatabases(t));
});

export const glueDatabasesPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const name = str(b.name);
  check(glueIdentifierError(name, "Database name"));
  return Response.json(
    await createGlueDatabase(t, {
      name,
      description: str(b.description) || undefined,
      locationUri: str(b.locationUri) || undefined,
      tags: tagsOf(b.tags),
    }),
    { status: 201 },
  );
});

export const glueDatabasesPATCH = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const name = need(str(b.name), "a database name");
  return Response.json(
    await updateGlueDatabase(t, name, {
      description: typeof b.description === "string" ? b.description : undefined,
      locationUri: typeof b.locationUri === "string" ? b.locationUri : undefined,
      tags: Array.isArray(b.tags) ? tagsOf(b.tags) : undefined,
    }),
  );
});

export const glueDatabasesDELETE = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const name = need(str(url.searchParams.get("name")), "a database name");
  await deleteGlueDatabase(t, name);
  return Response.json({ deleted: true });
});

export const glueTablesGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  if (url.searchParams.get("options") === "1") {
    const [databases, buckets] = await Promise.all([
      listGlueDatabases(t).catch(() => []),
      listBuckets(t).catch(() => []),
    ]);
    return Response.json({
      databases: databases.map((d) => ({ name: d.name })),
      buckets: buckets.map((b) => ({ name: b.name })),
    });
  }
  const database = str(url.searchParams.get("database"));
  const name = str(url.searchParams.get("name"));
  if (database && name) {
    return Response.json(await getGlueTable(t, database, name));
  }
  return Response.json(await listGlueTables(t, database || undefined));
});

export const glueTablesPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const kind = str(b.kind) || "create";

  if (kind === "add-partition") {
    const databaseName = need(str(b.databaseName), "a database name");
    const tableName = need(str(b.tableName), "a table name");
    const values = (Array.isArray(b.values) ? b.values : []).map((v) => str(v)).filter(Boolean);
    const location = need(str(b.location), "a partition S3 location");
    return Response.json(await createGluePartition(t, databaseName, tableName, { values, location }), {
      status: 201,
    });
  }

  const databaseName = str(b.databaseName);
  const name = str(b.name);
  const location = str(b.location);
  const columns = colsOf(b.columns);
  const partitionKeys = colsOf(b.partitionKeys);
  const formatRaw = str(b.format) || "csv";
  const format: GlueTableFormat = VALID_FORMATS.has(formatRaw) ? (formatRaw as GlueTableFormat) : "csv";

  check(glueTableFormError({ databaseName, name, location, columns }));
  return Response.json(
    await createGlueTable(t, {
      databaseName,
      name,
      format,
      delimiter: typeof b.delimiter === "string" ? b.delimiter : undefined,
      location,
      columns,
      partitionKeys,
      tags: tagsOf(b.tags),
    }),
    { status: 201 },
  );
});

export const glueTablesPATCH = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const databaseName = need(str(b.databaseName), "a database name");
  const tableName = need(str(b.tableName), "a table name");
  if (str(b.kind) === "tags") {
    return Response.json(await updateGlueTableTags(t, databaseName, tableName, tagsOf(b.tags)));
  }
  throw bad("Unknown Glue table update action.");
});

export const glueTablesDELETE = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const database = need(str(url.searchParams.get("database")), "a database name");
  const name = need(str(url.searchParams.get("name")), "a table name");
  const partitionRaw = url.searchParams.get("partition");
  if (partitionRaw) {
    let values: string[];
    try {
      values = JSON.parse(partitionRaw) as string[];
    } catch {
      values = partitionRaw.split(",");
    }
    return Response.json(await deleteGluePartition(t, database, name, values));
  }
  await deleteGlueTable(t, database, name);
  return Response.json({ deleted: true });
});

export const glueCrawlersGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  if (url.searchParams.get("options") === "1") {
    const [databases, buckets, roles] = await Promise.all([
      listGlueDatabases(t).catch(() => []),
      listBuckets(t).catch(() => []),
      listRoles(t).catch(() => []),
    ]);
    return Response.json({
      databases: databases.map((d) => ({ name: d.name })),
      buckets: buckets.map((b) => ({ name: b.name })),
      roles: roles.map((r) => ({ name: r.name, arn: r.arn })),
    });
  }
  return Response.json(await listGlueCrawlers(t));
});

export const glueCrawlersPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const kind = str(b.kind) || "create";

  if (kind === "start") {
    const name = need(str(b.name), "a crawler name");
    return Response.json(await startGlueCrawler(t, name));
  }
  if (kind === "stop") {
    const name = need(str(b.name), "a crawler name");
    return Response.json(await stopGlueCrawler(t, name));
  }

  const name = str(b.name);
  const databaseName = str(b.databaseName);
  const s3Target = str(b.s3Target);
  check(glueCrawlerFormError({ name, databaseName, s3Target }));
  return Response.json(
    await createGlueCrawler(t, {
      name,
      databaseName,
      s3Targets: [s3Target],
      roleArn: str(b.roleArn) || undefined,
      description: str(b.description) || undefined,
    }),
    { status: 201 },
  );
});

export const glueCrawlersDELETE = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const name = need(str(url.searchParams.get("name")), "a crawler name");
  await deleteGlueCrawler(t, name);
  return Response.json({ deleted: true });
});

export const glueJobsGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const runsFor = str(url.searchParams.get("runs"));
  if (runsFor) return Response.json(await listGlueJobRuns(t, runsFor));
  if (url.searchParams.get("options") === "1") {
    const [buckets, roles] = await Promise.all([
      listBuckets(t).catch(() => []),
      listRoles(t).catch(() => []),
    ]);
    return Response.json({
      buckets: buckets.map((b) => ({ name: b.name })),
      roles: roles.map((r) => ({ name: r.name, arn: r.arn })),
    });
  }
  return Response.json(await listGlueJobs(t));
});

export const glueJobsPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const kind = str(b.kind) || "create";

  if (kind === "start-run") {
    const name = need(str(b.name), "a job name");
    return Response.json(await startGlueJobRun(t, name), { status: 201 });
  }

  const name = str(b.name);
  const scriptLocation = str(b.scriptLocation);
  check(glueJobFormError({ name, scriptLocation }));
  const workerRaw = str(b.workerType);
  const workerType =
    workerRaw === "Standard" || workerRaw === "G.1X" || workerRaw === "G.2X" ? workerRaw : "G.1X";
  const numberOfWorkers = typeof b.numberOfWorkers === "number" && b.numberOfWorkers >= 2 ? b.numberOfWorkers : 2;
  return Response.json(
    await createGlueJob(t, {
      name,
      description: str(b.description) || undefined,
      scriptLocation,
      roleArn: str(b.roleArn) || undefined,
      workerType,
      numberOfWorkers,
    }),
    { status: 201 },
  );
});

export const glueJobsDELETE = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const name = need(str(url.searchParams.get("name")), "a job name");
  await deleteGlueJob(t, name);
  return Response.json({ deleted: true });
});
