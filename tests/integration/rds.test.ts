import { rmdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { defaultCreateDatabaseForm } from "@/lib/rds";
import { instanceDir } from "@/server/emulator/config";
import { startEmulator, stopEmulator } from "@/server/emulator/manager";
import { clearCalls, listCalls } from "@/server/recorder/recorder";
import * as rds from "@/server/services/rds";
import * as rdsExtras from "@/server/services/rds-extras";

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

describe("Aurora and RDS service against aws-emulator", () => {
  it("creates an Aurora PostgreSQL cluster, queries it via RDS Data API, manages standalone RDS + snapshots + logs + parameter groups, and cleans up", async () => {
    const t = { port, region: "us-east-1" };
    clearCalls(port);

    // 1. Options & engine discovery works without DefaultOnly error.
    const opts = await rds.listCreateOptions(t);
    expect(opts.engines["aurora-postgresql"].length).toBeGreaterThan(0);
    expect(opts.vpcs.length).toBeGreaterThan(0);

    // 2. Create Aurora PostgreSQL Serverless v2 cluster + writer with Secrets Manager & Data API.
    const auroraForm = {
      ...defaultCreateDatabaseForm("aurora-postgresql"),
      identifier: "it-aurora-pg",
      writerIdentifier: "it-aurora-pg-writer",
      initialDbName: "appdb",
      enableDataApi: true,
      credentialsMode: "secrets-manager" as const,
      vpcId: opts.vpcs.find((v) => v.isDefault)?.id ?? opts.vpcs[0].id,
    };
    const createdCluster = await rds.createDatabase(t, auroraForm);
    expect(createdCluster).toEqual({ kind: "cluster", id: "it-aurora-pg" });

    const { cluster } = await waitFor(
      () => rds.getCluster(t, "it-aurora-pg"),
      (d) => d.cluster.status === "available" && Boolean(d.cluster.masterSecretArn) && d.members.every((m) => m.status === "available"),
    );
    expect(cluster.status).toBe("available");
    expect(cluster.httpEndpointEnabled).toBe(true);
    expect(cluster.masterSecretArn).toBeTruthy();

    // 3. Execute real SQL via RDS Data API.
    await rdsExtras.executeSql(t, {
      resourceArn: cluster.arn,
      secretArn: cluster.masterSecretArn!,
      database: "appdb",
      sql: "CREATE TABLE items (id SERIAL PRIMARY KEY, name TEXT NOT NULL, active BOOLEAN DEFAULT TRUE)",
    });
    const inserted = await rdsExtras.executeSql(t, {
      resourceArn: cluster.arn,
      secretArn: cluster.masterSecretArn!,
      database: "appdb",
      sql: "INSERT INTO items (name, active) VALUES ('first', true), ('second', false) RETURNING id, name, active",
    });
    expect(inserted.columns.map((c) => c.name)).toEqual(["id", "name", "active"]);
    expect(inserted.rows).toEqual([
      { id: 1, name: "first", active: true },
      { id: 2, name: "second", active: false },
    ]);

    const selected = await rdsExtras.executeSql(t, {
      resourceArn: cluster.arn,
      secretArn: cluster.masterSecretArn!,
      database: "appdb",
      sql: "SELECT name FROM items WHERE active = true",
    });
    expect(selected.rows).toEqual([{ name: "first" }]);

    // 4. Create standalone RDS PostgreSQL instance, take snapshot, inspect logs & custom parameter group.
    const pgForm = {
      ...defaultCreateDatabaseForm("postgres"),
      identifier: "it-rds-pg",
      credentialsMode: "self-managed" as const,
      masterPassword: "Password1234!",
      confirmPassword: "Password1234!",
      vpcId: opts.vpcs.find((v) => v.isDefault)?.id ?? opts.vpcs[0].id,
    };
    await rds.createDatabase(t, pgForm);
    const pg = await waitFor(
      () => rds.getInstance(t, "it-rds-pg"),
      (i) => i.status === "available",
    );
    expect(pg.status).toBe("available");
    expect(pg.endpoint).toBeTruthy();

    await rdsExtras.createSnapshot(t, { kind: "instance", sourceId: "it-rds-pg", snapshotId: "it-rds-pg-snap" });
    const snaps = await rdsExtras.listSnapshots(t);
    expect(snaps.some((s) => s.id === "it-rds-pg-snap" && s.kind === "instance")).toBe(true);

    const logs = await rdsExtras.listLogFiles(t, "it-rds-pg");
    expect(logs.length).toBeGreaterThan(0);
    const portion = await rdsExtras.downloadLogFile(t, "it-rds-pg", logs[0].name);
    expect(portion.content.length).toBeGreaterThan(0);

    await rdsExtras.createParameterGroup(t, {
      kind: "instance",
      name: "it-custom-pg17",
      family: "postgres17",
      description: "Integration test group",
    });
    const pgDetail = await rdsExtras.getParameterGroup(t, { kind: "instance", name: "it-custom-pg17" });
    expect(pgDetail.parameters.length).toBeGreaterThan(0);
    await rdsExtras.modifyParameterGroup(t, {
      kind: "instance",
      name: "it-custom-pg17",
      parameters: [{ name: "deadlock_timeout", value: "2000", applyMethod: "pending-reboot" }],
    });
    await rdsExtras.deleteParameterGroup(t, { kind: "instance", name: "it-custom-pg17" });

    // 5. Verify unified listDatabases hierarchy & member-first deletion.
    const list = await rds.listDatabases(t);
    expect(list.rows.map((r) => [r.id, r.role])).toEqual([
      ["it-aurora-pg", "Regional cluster"],
      ["it-aurora-pg-writer", "Writer instance"],
      ["it-rds-pg", "Instance"],
    ]);

    await rds.deleteDatabase(t, { kind: "instance", id: "it-aurora-pg-writer", skipFinalSnapshot: true });
    await rds.deleteDatabase(t, { kind: "cluster", id: "it-aurora-pg", skipFinalSnapshot: true });
    await rds.deleteDatabase(t, { kind: "instance", id: "it-rds-pg", skipFinalSnapshot: true });
    await waitFor(
      () => rdsExtras.listSnapshots(t),
      (all) => all.some((s) => s.id === "it-rds-pg-snap" && s.status === "available"),
    );
    await rdsExtras.deleteSnapshot(t, { kind: "instance", snapshotId: "it-rds-pg-snap" });

    // 6. Verify recorded SDK calls include rds and rds-data with valid snippets.
    const calls = listCalls({ port });
    expect(calls.some((c) => c.service === "rds" && c.operation === "CreateDBCluster" && c.ok)).toBe(true);
    expect(calls.some((c) => c.service === "rds-data" && c.operation === "ExecuteStatement" && c.ok)).toBe(true);
    const dataCall = calls.find((c) => c.service === "rds-data" && c.operation === "ExecuteStatement")!;
    expect(dataCall.snippets.cli).toContain("aws rds-data execute-statement");
    expect(dataCall.snippets.javascript).toContain("@aws-sdk/client-rds-data");
    expect(dataCall.snippets.python).toContain('boto3.client("rds-data")');
  }, 60_000);
});
