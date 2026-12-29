import { rmdirSync } from "node:fs";
import { ListObjectsV2Command } from "@aws-sdk/client-s3";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getClient } from "@/server/aws/clients";
import { instanceDir } from "@/server/emulator/config";
import { startEmulator, stopEmulator } from "@/server/emulator/manager";
import { clearCalls, listCalls } from "@/server/recorder/recorder";
import * as athena from "@/server/services/athena";
import * as glue from "@/server/services/glue";

let port = 0;

beforeAll(async () => {
  ({ port } = await startEmulator(0));
});

afterAll(async () => {
  if (!port) return;
  await stopEmulator(port).catch(() => {});
  try {
    rmdirSync(instanceDir(port));
  } catch {
    // leave if non-empty
  }
});

async function waitFor<T>(fn: () => Promise<T>, ready: (v: T) => boolean, timeoutMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last = await fn();
  while (!ready(last) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 300));
    last = await fn();
  }
  return last;
}

describe("Amazon Athena & AWS Glue Data Catalog against aws-emulator", () => {
  it("seeds sample S3 data lake, runs live CSV/JSON SQL queries & views, manages workgroups/saved queries, and manages Glue tables, partitions, crawlers, and ETL jobs", async () => {
    const t = { port, region: "us-east-1" };
    clearCalls(port);

    // 1. Seed sample S3 data lake + Glue database & CSV/JSON tables
    const seeded = await glue.seedSampleDataLake(t);
    expect(seeded.database).toBe("sample_lake");
    expect(seeded.tables).toEqual(["orders", "events"]);

    const tables = await glue.listGlueTables(t, "sample_lake");
    expect(tables.map((x) => x.name).sort()).toEqual(["events", "orders"]);
    expect(await glue.countGlueTables(t)).toBeGreaterThanOrEqual(2);

    const taggedDb = await glue.updateGlueDatabase(t, "sample_lake", {
      description: "Tagged sample lake",
      tags: [{ key: "Env", value: "Test" }],
    });
    expect(taggedDb.tags).toContainEqual({ key: "Env", value: "Test" });

    // 2. Partitioned Glue table + partition + tags
    const partTbl = await glue.createGlueTable(t, {
      databaseName: "sample_lake",
      name: "part_logs",
      format: "csv",
      location: `s3://${seeded.bucket}/part_logs/`,
      columns: [
        { name: "code", type: "int" },
        { name: "msg", type: "string" },
      ],
      partitionKeys: [{ name: "dt", type: "string" }],
      tags: [{ key: "Domain", value: "Ops" }],
    });
    expect(partTbl.partitionKeys).toHaveLength(1);
    expect(partTbl.tags).toContainEqual({ key: "Domain", value: "Ops" });

    const withPart = await glue.createGluePartition(t, "sample_lake", "part_logs", {
      values: ["2026-12"],
      location: `s3://${seeded.bucket}/part_logs/dt=2026-12/`,
    });
    expect(withPart.partitions).toHaveLength(1);
    expect(withPart.partitions[0]?.values).toEqual(["2026-12"]);

    // 3. Glue Crawler (auto-provisions Port9297GlueServiceRole trusting glue.amazonaws.com)
    const crawler = await glue.createGlueCrawler(t, {
      name: "it-events-crawler",
      databaseName: "sample_lake",
      s3Targets: [`s3://${seeded.bucket}/events/`],
    });
    expect(crawler.name).toBe("it-events-crawler");

    await glue.startGlueCrawler(t, "it-events-crawler");
    const crawled = await waitFor(
      () => glue.getGlueCrawler(t, "it-events-crawler"),
      (c) => c.state === "READY" && Boolean(c.lastCrawlStatus),
    );
    expect(crawled.lastCrawlStatus).toBe("SUCCEEDED");

    // 4. Glue ETL Job + StartJobRun
    await glue.createGlueJob(t, {
      name: "it-etl-job",
      scriptLocation: `s3://${seeded.bucket}/scripts/etl.py`,
      workerType: "G.1X",
      numberOfWorkers: 2,
    });
    const runRes = await glue.startGlueJobRun(t, "it-etl-job");
    expect(runRes.jobRunId).toBeTruthy();
    const runs = await glue.listGlueJobRuns(t, "it-etl-job");
    expect(runs.some((r) => r.id === runRes.jobRunId)).toBe(true);

    // 5. Athena custom WorkGroup + tags + NamedQuery + PreparedStatement
    const wg = await athena.createWorkGroup(t, {
      name: "it-analytics-wg",
      description: "Integration test workgroup",
      outputLocation: `s3://${seeded.bucket}/wg-out/`,
      enforceWorkGroupConfiguration: true,
      publishCloudWatchMetricsEnabled: true,
      tags: [{ key: "Team", value: "Data" }],
    });
    expect(wg.name).toBe("it-analytics-wg");
    expect(wg.tags).toContainEqual({ key: "Team", value: "Data" });

    const nq = await athena.createNamedQuery(t, {
      name: "Top customers",
      database: "sample_lake",
      workGroup: "it-analytics-wg",
      queryString: "SELECT customer, COUNT(*) AS cnt, SUM(amount) AS total FROM orders GROUP BY customer ORDER BY total DESC",
    });
    expect(nq.id).toBeTruthy();
    expect((await athena.listNamedQueries(t, "it-analytics-wg")).some((q) => q.id === nq.id)).toBe(true);

    await athena.createPreparedStatement(t, {
      name: "by_customer",
      workGroup: "it-analytics-wg",
      queryStatement: "SELECT * FROM orders WHERE customer = ?",
    });
    expect((await athena.listPreparedStatements(t, "it-analytics-wg")).some((p) => p.name === "by_customer")).toBe(true);

    // 6. Live Athena SQL queries: CSV GROUP BY, JSON SerDe SELECT, CREATE VIEW + SELECT VIEW
    const aggRes = await athena.runAthenaQuery(t, {
      queryString: "SELECT customer, COUNT(*) AS cnt, SUM(amount) AS total FROM orders GROUP BY customer ORDER BY total DESC",
      database: "sample_lake",
      workGroup: "it-analytics-wg",
    });
    expect(aggRes.execution.state).toBe("SUCCEEDED");
    expect(aggRes.execution.dataScannedBytes).toBeGreaterThan(0);
    expect(aggRes.results?.columns.map((c) => c.name)).toEqual(["customer", "cnt", "total"]);
    expect(aggRes.results?.rows).toHaveLength(3);
    expect(aggRes.results?.rows[0]?.[0]).toBe("Grace Hopper");

    // Verify result CSV was written to S3
    const s3 = await getClient("s3", port, t.region);
    const outObjs = await s3.send(new ListObjectsV2Command({ Bucket: seeded.bucket, Prefix: "wg-out/" }));
    expect((outObjs.Contents ?? []).some((o) => o.Key?.includes(`${aggRes.execution.id}.csv`))).toBe(true);

    const jsonRes = await athena.runAthenaQuery(t, {
      queryString: "SELECT id, kind, username FROM events ORDER BY id",
      database: "sample_lake",
      workGroup: "it-analytics-wg",
    });
    expect(jsonRes.execution.state).toBe("SUCCEEDED");
    expect(jsonRes.results?.rows).toEqual([
      ["101", "login", "ada"],
      ["102", "purchase", "grace"],
      ["103", "purchase", "ada"],
    ]);

    const viewDdl = await athena.runAthenaQuery(t, {
      queryString: "CREATE VIEW paid_orders AS SELECT order_id, customer FROM orders WHERE status = 'paid'",
      database: "sample_lake",
      workGroup: "it-analytics-wg",
    });
    expect(viewDdl.execution.state).toBe("SUCCEEDED");

    const viewSelect = await athena.runAthenaQuery(t, {
      queryString: "SELECT order_id, customer FROM paid_orders ORDER BY order_id",
      database: "sample_lake",
      workGroup: "it-analytics-wg",
    });
    expect(viewSelect.execution.state).toBe("SUCCEEDED");
    expect(viewSelect.results?.rows).toHaveLength(3);

    // Recent queries scoped to workgroup
    const history = await athena.listAthenaQueryExecutions(t, "it-analytics-wg");
    expect(history.length).toBeGreaterThanOrEqual(4);

    // 7. Teardown
    await athena.deletePreparedStatement(t, "by_customer", "it-analytics-wg");
    await athena.deleteNamedQuery(t, nq.id);
    await athena.deleteWorkGroup(t, "it-analytics-wg");
    await glue.deleteGlueJob(t, "it-etl-job");
    await glue.deleteGlueCrawler(t, "it-events-crawler");
    await glue.deleteGluePartition(t, "sample_lake", "part_logs", ["2026-12"]);
    await glue.deleteGlueTable(t, "sample_lake", "part_logs");
    await glue.deleteGlueTable(t, "sample_lake", "paid_orders").catch(() => {});
    await glue.deleteGlueTable(t, "sample_lake", "orders");
    await glue.deleteGlueTable(t, "sample_lake", "events");
    await glue.deleteGlueDatabase(t, "sample_lake");

    // Verify CLI snippets recorded for both athena and glue
    const calls = listCalls({ port });
    expect(calls.some((c) => c.service === "athena" && c.snippets.cli.startsWith("aws athena "))).toBe(true);
    expect(calls.some((c) => c.service === "glue" && c.snippets.cli.startsWith("aws glue "))).toBe(true);
  }, 60_000);
});
