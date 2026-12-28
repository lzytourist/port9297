import { describe, expect, it } from "vitest";
import {
  acuRangeError,
  buildDatabaseRows,
  canDeleteCluster,
  createDatabaseError,
  dbIdentifierError,
  defaultCreateDatabaseForm,
  formatSqlField,
  initialDbNameError,
  isRdsTransitioning,
  masterPasswordError,
  masterUsernameError,
  normalizeQueryResult,
  parameterGroupNameError,
  pollRds,
  portError,
  queryRowsToCsv,
  rdsTagsError,
  sqlTemplates,
  statusIndicatorOf,
  storageError,
  subnetGroupError,
  type DbClusterSummary,
  type DbInstanceSummary,
} from "@/lib/rds";

function makeCluster(patch: Partial<DbClusterSummary> = {}): DbClusterSummary {
  return {
    id: "aurora-1",
    arn: "arn:aws:rds:us-east-1:000000000000:cluster:aurora-1",
    engine: "aurora-postgresql",
    engineVersion: "17.9",
    status: "available",
    httpEndpointEnabled: true,
    serverlessV2: { minCapacity: 0.5, maxCapacity: 16 },
    multiAz: false,
    securityGroups: [],
    backupRetentionPeriod: 1,
    storageEncrypted: true,
    deletionProtection: false,
    copyTagsToSnapshot: true,
    logExports: [],
    members: [
      { id: "aurora-1-reader", isWriter: false },
      { id: "aurora-1-writer", isWriter: true },
    ],
    tags: [],
    ...patch,
  };
}

function makeInstance(patch: Partial<DbInstanceSummary> = {}): DbInstanceSummary {
  return {
    id: "rds-1",
    arn: "arn:aws:rds:us-east-1:000000000000:db:rds-1",
    engine: "postgres",
    engineVersion: "18.3",
    status: "available",
    instanceClass: "db.t3.micro",
    az: "us-east-1a",
    multiAz: false,
    publiclyAccessible: false,
    storageEncrypted: true,
    subnets: [],
    securityGroups: [],
    parameterGroups: [],
    backupRetentionPeriod: 1,
    autoMinorVersionUpgrade: true,
    deletionProtection: false,
    copyTagsToSnapshot: true,
    logExports: [],
    tags: [],
    ...patch,
  };
}

describe("buildDatabaseRows & cluster deletion rules", () => {
  it("groups Aurora members indented under their cluster (writer first), followed by standalone instances", () => {
    const cluster = makeCluster();
    const writer = makeInstance({ id: "aurora-1-writer", clusterId: "aurora-1", engine: "aurora-postgresql", instanceClass: "db.serverless", az: "us-east-1a" });
    const reader = makeInstance({ id: "aurora-1-reader", clusterId: "aurora-1", engine: "aurora-postgresql", instanceClass: "db.serverless", az: "us-east-1b" });
    const standalone = makeInstance({ id: "standalone-pg" });

    const rows = buildDatabaseRows([cluster], [standalone, reader, writer]);
    expect(rows.map((r) => [r.id, r.role, r.indented])).toEqual([
      ["aurora-1", "Regional cluster", false],
      ["aurora-1-writer", "Writer instance", true],
      ["aurora-1-reader", "Reader instance", true],
      ["standalone-pg", "Instance", false],
    ]);
    expect(rows[0].size).toBe("Serverless v2 (0.5 - 16 ACUs)");
    expect(rows[0].regionAz).toBe("2 AZs");
    expect(rows[0].hasActiveMembers).toBe(true);
  });

  it("allows deleting a cluster only when all member instances are absent or deleting", () => {
    const c = makeCluster();
    expect(canDeleteCluster(c, [])).toBe(true);
    expect(canDeleteCluster(c, [makeInstance({ id: "m1", clusterId: "aurora-1", status: "available" })])).toBe(false);
    expect(canDeleteCluster(c, [makeInstance({ id: "m1", clusterId: "aurora-1", status: "deleting" })])).toBe(true);
  });
});

describe("status & polling", () => {
  it("maps statuses and polls only when transitioning", () => {
    expect(statusIndicatorOf("available")).toEqual({ type: "success", label: "Available" });
    expect(statusIndicatorOf("stopped")).toEqual({ type: "stopped", label: "Stopped" });
    expect(statusIndicatorOf("failed").type).toBe("error");
    expect(statusIndicatorOf("creating").type).toBe("in-progress");
    expect(isRdsTransitioning("creating")).toBe(true);
    expect(isRdsTransitioning("available")).toBe(false);
    expect(pollRds(["available", "stopped"])).toBe(0);
    expect(pollRds(["available", "modifying"])).toBe(2000);
  });
});

describe("RDS validators", () => {
  it("validates DB identifiers", () => {
    expect(dbIdentifierError("my-db-1")).toBeNull();
    expect(dbIdentifierError("")).toMatch(/Enter/);
    expect(dbIdentifierError("1bad")).toMatch(/start with a letter/);
    expect(dbIdentifierError("bad-")).toMatch(/end with a hyphen/);
    expect(dbIdentifierError("bad--id")).toMatch(/consecutive hyphens/);
    expect(dbIdentifierError("a".repeat(64))).toMatch(/63/);
  });

  it("validates master usernames and passwords", () => {
    expect(masterUsernameError("postgres", "postgres")).toBeNull();
    expect(masterUsernameError("rdsadmin", "postgres")).toMatch(/reserved/);
    expect(masterUsernameError("a".repeat(17), "mysql")).toMatch(/16/);
    expect(masterUsernameError("a".repeat(17), "postgres")).toBeNull();

    expect(masterPasswordError("StrongPass123!")).toBeNull();
    expect(masterPasswordError("short")).toMatch(/8 and 128/);
    expect(masterPasswordError("bad/pass123")).toMatch(/can't contain/);
    expect(masterPasswordError("bad@pass123")).toMatch(/can't contain/);
  });

  it("validates initial DB name, ports, ACUs, and storage", () => {
    expect(initialDbNameError("")).toBeNull();
    expect(initialDbNameError("app_db_1")).toBeNull();
    expect(initialDbNameError("bad-name")).toMatch(/underscores/);

    expect(portError(5432)).toBeNull();
    expect(portError(80)).toMatch(/1150/);

    expect(acuRangeError(0.5, 16)).toBeNull();
    expect(acuRangeError(4, 2)).toMatch(/exceed/);
    expect(acuRangeError(0.3, 4)).toMatch(/0.5/);

    expect(storageError(20, false, 100, "gp3")).toBeNull();
    expect(storageError(50, false, 100, "io1")).toMatch(/100/);
    expect(storageError(50, true, 50, "gp3")).toMatch(/greater than 50/);
  });

  it("validates subnet groups (>=2 distinct AZs), parameter groups, and tags", () => {
    expect(subnetGroupError("app-subnets", "App DB subnets", ["us-east-1a", "us-east-1b"])).toBeNull();
    expect(subnetGroupError("app-subnets", "App DB subnets", ["us-east-1a", "us-east-1a"])).toMatch(/two distinct Availability Zones/);
    expect(subnetGroupError("default", "desc", ["us-east-1a", "us-east-1b"])).toMatch(/default/);

    expect(parameterGroupNameError("custom-pg17")).toBeNull();
    expect(parameterGroupNameError("default.postgres17")).toMatch(/default\./);

    expect(rdsTagsError([{ key: "Env", value: "Dev" }])).toBeNull();
    expect(rdsTagsError([{ key: "aws:test", value: "1" }])).toMatch(/aws:/);
    expect(rdsTagsError([{ key: "k", value: "1" }, { key: "k", value: "2" }])).toMatch(/Duplicate/);
  });

  it("validates the complete CreateDatabaseForm", () => {
    const aurora = defaultCreateDatabaseForm("aurora-postgresql");
    expect(createDatabaseError(aurora)).toBeNull();

    const selfManaged = { ...aurora, credentialsMode: "self-managed" as const, masterPassword: "Password123!", confirmPassword: "Password123!" };
    expect(createDatabaseError(selfManaged)).toBeNull();
    expect(createDatabaseError({ ...selfManaged, confirmPassword: "Mismatch123!" })).toMatch(/do not match/);
  });
});

describe("RDS Data API normalizer, CSV export, and SQL templates", () => {
  it("formats all RDS Data API field types", () => {
    expect(formatSqlField({ isNull: true })).toBeNull();
    expect(formatSqlField({ stringValue: "hello" })).toBe("hello");
    expect(formatSqlField({ longValue: 42 })).toBe(42);
    expect(formatSqlField({ doubleValue: 3.14 })).toBe(3.14);
    expect(formatSqlField({ booleanValue: true })).toBe(true);
    expect(formatSqlField({ blobValue: new Uint8Array([0xde, 0xad]) })).toBe("0xdead");
    expect(formatSqlField({ arrayValue: { longValues: [1, 2, 3] } })).toBe("[1,2,3]");
  });

  it("normalizes ExecuteStatement output and exports CSV", () => {
    const normalized = normalizeQueryResult({
      columnMetadata: [
        { name: "id", label: "id", typeName: "serial" },
        { name: "title", label: "title", typeName: "text" },
        { name: "done", label: "done", typeName: "bool" },
      ],
      records: [
        [{ longValue: 1 }, { stringValue: 'Hello, "world"' }, { booleanValue: true }],
        [{ longValue: 2 }, { isNull: true }, { booleanValue: false }],
      ],
      numberOfRecordsUpdated: 0,
    });
    expect(normalized.columns.map((c) => c.name)).toEqual(["id", "title", "done"]);
    expect(normalized.rows).toEqual([
      { id: 1, title: 'Hello, "world"', done: true },
      { id: 2, title: null, done: false },
    ]);
    expect(queryRowsToCsv(["id", "title", "done"], normalized.rows)).toBe(
      'id,title,done\n1,"Hello, ""world""",true\n2,,false',
    );
  });

  it("provides dialect-specific SQL templates", () => {
    expect(sqlTemplates("aurora-postgresql").tables).toContain("information_schema.tables");
    expect(sqlTemplates("aurora-mysql").tables).toBe("SHOW TABLES;");
  });
});
