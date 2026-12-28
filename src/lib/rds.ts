/**
 * Shared Aurora and RDS types, catalogs, hierarchy builder, SQL Data API normalizer,
 * and form validators. Pure functions: safe in both client components and server routes.
 */

export type RdsEngine = "aurora-postgresql" | "aurora-mysql" | "postgres" | "mysql" | "mariadb";

export interface EngineMeta {
  id: RdsEngine;
  label: string;
  shortLabel: string;
  description: string;
  isAurora: boolean;
  defaultPort: number;
  defaultUsername: string;
  defaultVersion: string;
  defaultFamily: string;
  logTypes: string[];
  supportsDataApi: boolean;
  dialect: "postgres" | "mysql";
}

export const ENGINES: Record<RdsEngine, EngineMeta> = {
  "aurora-postgresql": {
    id: "aurora-postgresql",
    label: "Aurora (PostgreSQL Compatible)",
    shortLabel: "Aurora PostgreSQL",
    description: "Serverless v2 or provisioned cluster compatible with PostgreSQL, with RDS Data API support.",
    isAurora: true,
    defaultPort: 5432,
    defaultUsername: "postgres",
    defaultVersion: "17.9",
    defaultFamily: "aurora-postgresql17",
    logTypes: ["postgresql"],
    supportsDataApi: true,
    dialect: "postgres",
  },
  "aurora-mysql": {
    id: "aurora-mysql",
    label: "Aurora (MySQL Compatible)",
    shortLabel: "Aurora MySQL",
    description: "Serverless v2 or provisioned cluster compatible with MySQL, with RDS Data API support.",
    isAurora: true,
    defaultPort: 3306,
    defaultUsername: "admin",
    defaultVersion: "8.0.mysql_aurora.3.10.3",
    defaultFamily: "aurora-mysql8.0",
    logTypes: ["error", "general", "slowquery", "audit"],
    supportsDataApi: true,
    dialect: "mysql",
  },
  postgres: {
    id: "postgres",
    label: "PostgreSQL",
    shortLabel: "PostgreSQL",
    description: "Managed open-source relational database.",
    isAurora: false,
    defaultPort: 5432,
    defaultUsername: "postgres",
    defaultVersion: "18.3",
    defaultFamily: "postgres18",
    logTypes: ["postgresql", "upgrade"],
    supportsDataApi: false,
    dialect: "postgres",
  },
  mysql: {
    id: "mysql",
    label: "MySQL",
    shortLabel: "MySQL",
    description: "Managed MySQL relational database.",
    isAurora: false,
    defaultPort: 3306,
    defaultUsername: "admin",
    defaultVersion: "8.4.4",
    defaultFamily: "mysql8.4",
    logTypes: ["error", "general", "slowquery"],
    supportsDataApi: false,
    dialect: "mysql",
  },
  mariadb: {
    id: "mariadb",
    label: "MariaDB",
    shortLabel: "MariaDB",
    description: "Managed MariaDB community relational database.",
    isAurora: false,
    defaultPort: 3306,
    defaultUsername: "admin",
    defaultVersion: "11.4.4",
    defaultFamily: "mariadb11.4",
    logTypes: ["error", "general", "slowquery"],
    supportsDataApi: false,
    dialect: "mysql",
  },
};

export const ENGINE_ORDER: RdsEngine[] = ["aurora-postgresql", "aurora-mysql", "postgres", "mysql", "mariadb"];

export function isKnownEngine(engine: string): engine is RdsEngine {
  return engine in ENGINES;
}

export function isAuroraEngine(engine: string): boolean {
  return engine.startsWith("aurora");
}

export function engineLabel(engine: string): string {
  if (isKnownEngine(engine)) return ENGINES[engine].shortLabel;
  if (engine.startsWith("oracle")) return `Oracle (${engine})`;
  if (engine.startsWith("sqlserver")) return `SQL Server (${engine})`;
  return engine || "-";
}

export interface InstanceClassOption {
  value: string;
  label: string;
  description: string;
  freeTier?: boolean;
}

export const AURORA_PROVISIONED_CLASSES: InstanceClassOption[] = [
  { value: "db.t4g.medium", label: "db.t4g.medium", description: "2 vCPU, 4 GiB RAM (Burstable)" },
  { value: "db.t4g.large", label: "db.t4g.large", description: "2 vCPU, 8 GiB RAM (Burstable)" },
  { value: "db.r6g.large", label: "db.r6g.large", description: "2 vCPU, 16 GiB RAM (Memory optimized)" },
  { value: "db.r6g.xlarge", label: "db.r6g.xlarge", description: "4 vCPU, 32 GiB RAM (Memory optimized)" },
  { value: "db.r6i.large", label: "db.r6i.large", description: "2 vCPU, 16 GiB RAM (Memory optimized)" },
];

export const AURORA_CLASSES: InstanceClassOption[] = [
  { value: "db.serverless", label: "db.serverless", description: "Aurora Serverless v2 (automatic ACU scaling)" },
  ...AURORA_PROVISIONED_CLASSES,
];

export const RDS_INSTANCE_CLASSES: InstanceClassOption[] = [
  { value: "db.t3.micro", label: "db.t3.micro", description: "2 vCPU, 1 GiB RAM (Burstable)", freeTier: true },
  { value: "db.t3.small", label: "db.t3.small", description: "2 vCPU, 2 GiB RAM (Burstable)" },
  { value: "db.t4g.micro", label: "db.t4g.micro", description: "2 vCPU, 1 GiB RAM (Burstable)", freeTier: true },
  { value: "db.t4g.small", label: "db.t4g.small", description: "2 vCPU, 2 GiB RAM (Burstable)" },
  { value: "db.t4g.medium", label: "db.t4g.medium", description: "2 vCPU, 4 GiB RAM (Burstable)" },
  { value: "db.m6g.large", label: "db.m6g.large", description: "2 vCPU, 8 GiB RAM (Standard)" },
  { value: "db.r6g.large", label: "db.r6g.large", description: "2 vCPU, 16 GiB RAM (Memory optimized)" },
];

export const STORAGE_TYPES = [
  { value: "gp3", label: "General Purpose SSD (gp3)", description: "Cost-effective SSD storage with baseline 3,000 IOPS." },
  { value: "gp2", label: "General Purpose SSD (gp2)", description: "General purpose SSD storage." },
  { value: "io1", label: "Provisioned IOPS SSD (io1)", description: "High-performance IOPS-intensive workloads." },
] as const;

export type StorageType = (typeof STORAGE_TYPES)[number]["value"];

// ---------- Resource Interfaces ----------

export interface TagPair {
  key: string;
  value: string;
}

export interface ClusterMember {
  id: string;
  isWriter: boolean;
  promotionTier?: number;
  parameterGroupStatus?: string;
}

export interface DbClusterSummary {
  id: string;
  arn: string;
  resourceId?: string;
  engine: string;
  engineVersion: string;
  status: string;
  endpoint?: string;
  readerEndpoint?: string;
  port?: number;
  databaseName?: string;
  masterUsername?: string;
  masterSecretArn?: string;
  masterSecretStatus?: string;
  httpEndpointEnabled: boolean;
  serverlessV2?: { minCapacity: number; maxCapacity: number };
  multiAz: boolean;
  vpcId?: string;
  subnetGroup?: string;
  securityGroups: { id: string; status: string }[];
  parameterGroup?: string;
  backupRetentionPeriod: number;
  preferredBackupWindow?: string;
  preferredMaintenanceWindow?: string;
  storageEncrypted: boolean;
  kmsKeyId?: string;
  deletionProtection: boolean;
  copyTagsToSnapshot: boolean;
  logExports: string[];
  earliestRestorableTime?: string;
  latestRestorableTime?: string;
  createdAt?: string;
  members: ClusterMember[];
  tags: TagPair[];
}

export type DbClusterDetails = DbClusterSummary;

export interface DbInstanceSummary {
  id: string;
  arn: string;
  resourceId?: string;
  clusterId?: string;
  isClusterWriter?: boolean;
  engine: string;
  engineVersion: string;
  status: string;
  instanceClass: string;
  endpoint?: string;
  port?: number;
  az?: string;
  multiAz: boolean;
  publiclyAccessible: boolean;
  storageType?: string;
  allocatedStorage?: number;
  maxAllocatedStorage?: number;
  storageEncrypted: boolean;
  kmsKeyId?: string;
  vpcId?: string;
  subnetGroup?: string;
  subnets: { id: string; az: string; status: string }[];
  securityGroups: { id: string; status: string }[];
  parameterGroups: { name: string; status: string }[];
  databaseName?: string;
  masterUsername?: string;
  masterSecretArn?: string;
  masterSecretStatus?: string;
  backupRetentionPeriod: number;
  preferredBackupWindow?: string;
  preferredMaintenanceWindow?: string;
  autoMinorVersionUpgrade: boolean;
  deletionProtection: boolean;
  copyTagsToSnapshot: boolean;
  logExports: string[];
  licenseModel?: string;
  caIdentifier?: string;
  createdAt?: string;
  tags: TagPair[];
}

export type DbInstanceDetails = DbInstanceSummary;

export type DatabaseRole = "Regional cluster" | "Writer instance" | "Reader instance" | "Instance";

export interface DatabaseRow {
  key: string;
  kind: "cluster" | "instance";
  id: string;
  role: DatabaseRole;
  clusterId?: string;
  indented: boolean;
  engine: string;
  engineVersion: string;
  regionAz: string;
  size: string;
  status: string;
  vpcId?: string;
  multiAz: boolean;
  endpoint?: string;
  port?: number;
  httpEndpointEnabled?: boolean;
  deletionProtection: boolean;
  hasActiveMembers?: boolean;
}

export interface SnapshotSummary {
  key: string;
  kind: "cluster" | "instance";
  id: string;
  sourceId: string;
  snapshotType: string;
  engine: string;
  engineVersion: string;
  status: string;
  allocatedStorage?: number;
  percentProgress?: number;
  encrypted: boolean;
  vpcId?: string;
  createdAt?: string;
  arn: string;
}

export interface SubnetGroupSummary {
  name: string;
  arn: string;
  description: string;
  status: string;
  vpcId: string;
  subnets: { id: string; az: string; status: string }[];
}

export interface ParameterGroupSummary {
  key: string;
  kind: "instance" | "cluster";
  name: string;
  arn: string;
  family: string;
  description: string;
  isDefault: boolean;
}

export interface DbParameter {
  name: string;
  value: string;
  defaultValue?: string;
  allowedValues?: string;
  dataType: string;
  applyType: string;
  applyMethod: string;
  isModifiable: boolean;
  source: string;
  description: string;
}

export interface RdsEvent {
  date?: string;
  sourceId: string;
  sourceType: string;
  categories: string[];
  message: string;
}

export interface DbLogFile {
  name: string;
  lastWritten?: string;
  size: number;
}

export interface EngineVersionOption {
  engine: string;
  version: string;
  family: string;
  description?: string;
  isDefault?: boolean;
}

export interface RdsCreateOptions {
  engines: Record<RdsEngine, EngineVersionOption[]>;
  vpcs: { id: string; name: string; cidr: string; isDefault: boolean }[];
  subnets: { id: string; vpcId: string; az: string; cidr: string; name: string }[];
  securityGroups: { id: string; name: string; vpcId: string; description: string }[];
  subnetGroups: SubnetGroupSummary[];
  parameterGroups: ParameterGroupSummary[];
  kmsKeys: { id: string; arn: string; alias?: string; description?: string }[];
}

// ---------- Status & Hierarchy ----------

export type StatusIndicatorType = "success" | "stopped" | "error" | "in-progress" | "pending";

const TRANSITIONAL_STATUSES = new Set([
  "creating",
  "modifying",
  "starting",
  "stopping",
  "rebooting",
  "deleting",
  "backing-up",
  "upgrading",
  "renaming",
  "resetting-master-credentials",
  "configuring-log-exports",
  "configuring-enhanced-monitoring",
  "maintenance",
  "copying",
]);

const ERROR_STATUSES = new Set([
  "failed",
  "restore-error",
  "incompatible-network",
  "incompatible-parameters",
  "incompatible-restore",
  "incompatible-option-group",
  "storage-full",
]);

export function isRdsTransitioning(status: string): boolean {
  return TRANSITIONAL_STATUSES.has(status.toLowerCase());
}

export function pollRds(statuses: string[]): number {
  return statuses.some(isRdsTransitioning) ? 2000 : 0;
}

export function statusIndicatorOf(status: string): { type: StatusIndicatorType; label: string } {
  const s = status.toLowerCase();
  const label = s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, " ") : "Unknown";
  if (s === "available") return { type: "success", label: "Available" };
  if (s === "stopped") return { type: "stopped", label: "Stopped" };
  if (ERROR_STATUSES.has(s)) return { type: "error", label };
  if (TRANSITIONAL_STATUSES.has(s)) return { type: "in-progress", label };
  return { type: "pending", label };
}

export function canDeleteCluster(cluster: Pick<DbClusterSummary, "id">, instances: Pick<DbInstanceSummary, "clusterId" | "status">[]): boolean {
  return !instances.some((i) => i.clusterId === cluster.id && i.status.toLowerCase() !== "deleting");
}

function clusterSizeLabel(c: DbClusterSummary, memberCount: number): string {
  if (c.serverlessV2) {
    return `Serverless v2 (${c.serverlessV2.minCapacity} - ${c.serverlessV2.maxCapacity} ACUs)`;
  }
  return memberCount === 1 ? "1 instance" : `${memberCount} instances`;
}

export function buildDatabaseRows(clusters: DbClusterSummary[], instances: DbInstanceSummary[]): DatabaseRow[] {
  const rows: DatabaseRow[] = [];
  const byCluster = new Map<string, DbInstanceSummary[]>();
  const standalone: DbInstanceSummary[] = [];

  for (const inst of instances) {
    if (inst.clusterId) {
      const list = byCluster.get(inst.clusterId) ?? [];
      list.push(inst);
      byCluster.set(inst.clusterId, list);
    } else {
      standalone.push(inst);
    }
  }

  const sortedClusters = [...clusters].sort((a, b) => a.id.localeCompare(b.id));
  const seenClusters = new Set<string>();

  for (const c of sortedClusters) {
    seenClusters.add(c.id);
    const members = byCluster.get(c.id) ?? [];
    const writerIds = new Set(c.members.filter((m) => m.isWriter).map((m) => m.id));
    const orderedMembers = [...members].sort((a, b) => {
      const aw = writerIds.has(a.id) || a.isClusterWriter ? 0 : 1;
      const bw = writerIds.has(b.id) || b.isClusterWriter ? 0 : 1;
      return aw - bw || a.id.localeCompare(b.id);
    });
    const azs = [...new Set(orderedMembers.map((m) => m.az).filter(Boolean))];
    rows.push({
      key: `cluster:${c.id}`,
      kind: "cluster",
      id: c.id,
      role: "Regional cluster",
      indented: false,
      engine: c.engine,
      engineVersion: c.engineVersion,
      regionAz: azs.length > 1 ? `${azs.length} AZs` : (azs[0] ?? "-"),
      size: clusterSizeLabel(c, orderedMembers.length),
      status: c.status,
      vpcId: c.vpcId ?? orderedMembers[0]?.vpcId,
      multiAz: c.multiAz || azs.length > 1,
      endpoint: c.endpoint,
      port: c.port,
      httpEndpointEnabled: c.httpEndpointEnabled,
      deletionProtection: c.deletionProtection,
      hasActiveMembers: !canDeleteCluster(c, members),
    });

    for (const m of orderedMembers) {
      const isWriter = writerIds.has(m.id) || Boolean(m.isClusterWriter);
      rows.push({
        key: `instance:${m.id}`,
        kind: "instance",
        id: m.id,
        role: isWriter ? "Writer instance" : "Reader instance",
        clusterId: c.id,
        indented: true,
        engine: m.engine,
        engineVersion: m.engineVersion,
        regionAz: m.az ?? "-",
        size: m.instanceClass,
        status: m.status,
        vpcId: m.vpcId ?? c.vpcId,
        multiAz: m.multiAz,
        endpoint: m.endpoint,
        port: m.port,
        httpEndpointEnabled: c.httpEndpointEnabled,
        deletionProtection: m.deletionProtection,
      });
    }
  }

  // Include any orphan member instances whose cluster wasn't returned, plus standalone instances.
  const remaining = [
    ...standalone,
    ...[...byCluster.entries()].filter(([cid]) => !seenClusters.has(cid)).flatMap(([, list]) => list),
  ].sort((a, b) => a.id.localeCompare(b.id));

  for (const inst of remaining) {
    rows.push({
      key: `instance:${inst.id}`,
      kind: "instance",
      id: inst.id,
      role: "Instance",
      clusterId: inst.clusterId,
      indented: false,
      engine: inst.engine,
      engineVersion: inst.engineVersion,
      regionAz: inst.az ?? "-",
      size: inst.instanceClass,
      status: inst.status,
      vpcId: inst.vpcId,
      multiAz: inst.multiAz,
      endpoint: inst.endpoint,
      port: inst.port,
      deletionProtection: inst.deletionProtection,
    });
  }

  return rows;
}

// ---------- RDS Data API SQL Normalizer & Templates ----------

export type SqlCell = string | number | boolean | null;

export interface SqlColumn {
  name: string;
  label: string;
  typeName: string;
}

export interface SqlQueryResult {
  columns: SqlColumn[];
  rows: Record<string, SqlCell>[];
  recordsUpdated: number;
  generatedFields: SqlCell[];
}

export function formatSqlField(field: Record<string, unknown> | undefined | null): SqlCell {
  if (!field || field.isNull === true) return null;
  if (typeof field.stringValue === "string") return field.stringValue;
  if (typeof field.longValue === "number") return field.longValue;
  if (typeof field.doubleValue === "number") return field.doubleValue;
  if (typeof field.booleanValue === "boolean") return field.booleanValue;
  if (field.blobValue instanceof Uint8Array) {
    return `0x${Array.from(field.blobValue, (b) => b.toString(16).padStart(2, "0")).join("")}`;
  }
  if (typeof field.blobValue === "string") return field.blobValue;
  if (field.arrayValue && typeof field.arrayValue === "object") {
    const arr = field.arrayValue as Record<string, unknown>;
    const values =
      arr.booleanValues ??
      arr.longValues ??
      arr.doubleValues ??
      arr.stringValues ??
      (Array.isArray(arr.arrayValues) ? arr.arrayValues : []);
    return JSON.stringify(values);
  }
  return null;
}

export function normalizeQueryResult(raw: {
  columnMetadata?: { name?: string; label?: string; typeName?: string }[];
  records?: Record<string, unknown>[][];
  numberOfRecordsUpdated?: number;
  generatedFields?: Record<string, unknown>[];
}): SqlQueryResult {
  const records = raw.records ?? [];
  const meta = raw.columnMetadata ?? [];
  const colCount = Math.max(meta.length, records[0]?.length ?? 0);

  const used = new Map<string, number>();
  const columns: SqlColumn[] = [];
  for (let i = 0; i < colCount; i++) {
    const m = meta[i];
    const base = m?.label || m?.name || `col_${i + 1}`;
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    const name = count === 0 ? base : `${base}_${count + 1}`;
    columns.push({ name, label: m?.label || m?.name || base, typeName: m?.typeName ?? "" });
  }

  const rows = records.map((record) => {
    const row: Record<string, SqlCell> = {};
    for (let i = 0; i < columns.length; i++) {
      row[columns[i].name] = formatSqlField(record[i]);
    }
    return row;
  });

  return {
    columns,
    rows,
    recordsUpdated: raw.numberOfRecordsUpdated ?? 0,
    generatedFields: (raw.generatedFields ?? []).map((f) => formatSqlField(f)),
  };
}

export function displaySqlCell(value: SqlCell): string {
  if (value === null || value === undefined) return "NULL";
  return String(value);
}

export function queryRowsToCsv(columns: string[], rows: Record<string, SqlCell>[]): string {
  const esc = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const header = columns.map(esc).join(",");
  const body = rows.map((r) => columns.map((c) => esc(r[c] === null || r[c] === undefined ? "" : String(r[c]))).join(","));
  return [header, ...body].join("\n");
}

export function sqlTemplates(engine: string): {
  tables: string;
  create: string;
  insert: string;
  select: string;
} {
  const isMysql = engine.includes("mysql") || engine.includes("mariadb");
  if (isMysql) {
    return {
      tables: "SHOW TABLES;",
      create: "CREATE TABLE IF NOT EXISTS notes (\n  id INT AUTO_INCREMENT PRIMARY KEY,\n  title VARCHAR(200) NOT NULL,\n  done BOOLEAN DEFAULT FALSE\n);",
      insert: "INSERT INTO notes (title, done) VALUES ('Try Aurora MySQL', true), ('Inspect API Call Log', false);",
      select: "SELECT id, title, done FROM notes ORDER BY id;",
    };
  }
  return {
    tables: "SELECT table_schema, table_name\nFROM information_schema.tables\nWHERE table_schema NOT IN ('pg_catalog', 'information_schema')\nORDER BY table_schema, table_name;",
    create: "CREATE TABLE IF NOT EXISTS notes (\n  id SERIAL PRIMARY KEY,\n  title TEXT NOT NULL,\n  done BOOLEAN DEFAULT FALSE\n);",
    insert: "INSERT INTO notes (title, done)\nVALUES ('Try Aurora PostgreSQL', true), ('Inspect API Call Log', false)\nRETURNING *;",
    select: "SELECT id, title, done FROM notes ORDER BY id;",
  };
}

// ---------- Form Models & Validation ----------

export type CreationMethod = "standard" | "easy";
export type DbTemplate = "production" | "devtest" | "freetier";
export type CredentialsMode = "secrets-manager" | "self-managed";
export type AuroraCapacityMode = "serverless" | "provisioned";

export interface CreateDatabaseForm {
  creationMethod: CreationMethod;
  engine: RdsEngine;
  engineVersion: string;
  template: DbTemplate;
  identifier: string;
  writerIdentifier: string;
  createReader: boolean;
  masterUsername: string;
  credentialsMode: CredentialsMode;
  masterPassword: string;
  confirmPassword: string;
  masterUserKmsKeyId: string;
  capacityMode: AuroraCapacityMode;
  minAcu: number;
  maxAcu: number;
  instanceClass: string;
  storageType: StorageType;
  allocatedStorage: number;
  enableStorageAutoscaling: boolean;
  maxAllocatedStorage: number;
  multiAz: boolean;
  vpcId: string;
  subnetGroupName: string;
  publiclyAccessible: boolean;
  securityGroupMode: "existing" | "create";
  securityGroupIds: string[];
  newSecurityGroupName: string;
  port: number;
  enableDataApi: boolean;
  initialDbName: string;
  clusterParameterGroup: string;
  instanceParameterGroup: string;
  backupRetentionPeriod: number;
  storageEncrypted: boolean;
  kmsKeyId: string;
  logExports: string[];
  autoMinorVersionUpgrade: boolean;
  deletionProtection: boolean;
  tags: TagPair[];
}

export function defaultCreateDatabaseForm(engine: RdsEngine = "aurora-postgresql"): CreateDatabaseForm {
  const meta = ENGINES[engine];
  return {
    creationMethod: "standard",
    engine,
    engineVersion: meta.defaultVersion,
    template: "devtest",
    identifier: "database-1",
    writerIdentifier: "database-1-instance-1",
    createReader: false,
    masterUsername: meta.defaultUsername,
    credentialsMode: meta.isAurora ? "secrets-manager" : "self-managed",
    masterPassword: "",
    confirmPassword: "",
    masterUserKmsKeyId: "",
    capacityMode: "serverless",
    minAcu: 0.5,
    maxAcu: 16,
    instanceClass: meta.isAurora ? "db.serverless" : "db.t3.micro",
    storageType: "gp3",
    allocatedStorage: 20,
    enableStorageAutoscaling: false,
    maxAllocatedStorage: 100,
    multiAz: false,
    vpcId: "",
    subnetGroupName: "automatic",
    publiclyAccessible: false,
    securityGroupMode: "existing",
    securityGroupIds: [],
    newSecurityGroupName: "rds-launch-wizard-1",
    port: meta.defaultPort,
    enableDataApi: meta.supportsDataApi,
    initialDbName: "",
    clusterParameterGroup: "",
    instanceParameterGroup: "",
    backupRetentionPeriod: 1,
    storageEncrypted: true,
    kmsKeyId: "",
    logExports: [],
    autoMinorVersionUpgrade: true,
    deletionProtection: false,
    tags: [],
  };
}

export function dbIdentifierError(id: string, what = "DB identifier"): string | null {
  if (!id) return `Enter a ${what}.`;
  if (id.length > 63) return `${what} must be 63 characters or fewer.`;
  if (!/^[a-zA-Z][a-zA-Z0-9-]*$/.test(id)) {
    return `${what} must start with a letter and contain only ASCII letters, digits, and hyphens.`;
  }
  if (id.endsWith("-")) return `${what} can't end with a hyphen.`;
  if (id.includes("--")) return `${what} can't contain two consecutive hyphens.`;
  return null;
}

const RESERVED_USERNAMES = new Set(["rdsadmin", "admin_rds", "rdsrepladmin"]);

export function masterUsernameError(user: string, engine: string): string | null {
  if (!user) return "Enter a master username.";
  const max = engine.includes("postgres") ? 63 : 16;
  if (user.length > max) return `Master username must be ${max} characters or fewer for ${engineLabel(engine)}.`;
  if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(user)) {
    return "Master username must start with a letter and contain only letters, numbers, and underscores.";
  }
  if (RESERVED_USERNAMES.has(user.toLowerCase())) {
    return `"${user}" is a reserved database username.`;
  }
  return null;
}

export function masterPasswordError(pw: string): string | null {
  if (!pw) return "Enter a master password.";
  if (pw.length < 8 || pw.length > 128) return "Master password must be between 8 and 128 characters.";
  if (!/^[\x21-\x7e]+$/.test(pw)) return "Master password can contain only printable ASCII characters without spaces.";
  if (/[/"@]/.test(pw)) return `Master password can't contain "/", "\\"", or "@".`;
  return null;
}

export function initialDbNameError(name: string): string | null {
  if (!name) return null;
  if (name.length > 64) return "Initial database name must be 64 characters or fewer.";
  if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name)) {
    return "Initial database name must start with a letter and contain only letters, numbers, and underscores.";
  }
  return null;
}

export function portError(port: number): string | null {
  if (!Number.isInteger(port) || port < 1150 || port > 65535) {
    return "Database port must be a whole number between 1150 and 65535.";
  }
  return null;
}

export function acuRangeError(min: number, max: number): string | null {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return "Enter valid Aurora Capacity Units (ACUs).";
  if (min < 0 || max < 0.5 || max > 128) return "ACU capacity must be between 0 (or 0.5) and 128.";
  if (min > max) return "Minimum ACUs cannot exceed maximum ACUs.";
  if (Math.round(min * 2) !== min * 2 || Math.round(max * 2) !== max * 2) {
    return "ACU values must be in increments of 0.5.";
  }
  return null;
}

export function storageError(allocated: number, enableAutoscaling: boolean, maxAllocated: number, storageType: string): string | null {
  const min = storageType === "io1" ? 100 : 20;
  if (!Number.isInteger(allocated) || allocated < min || allocated > 65536) {
    return `Allocated storage must be a whole number between ${min} and 65,536 GiB.`;
  }
  if (enableAutoscaling) {
    if (!Number.isInteger(maxAllocated) || maxAllocated <= allocated || maxAllocated > 65536) {
      return `Maximum storage threshold must be greater than ${allocated} GiB and at most 65,536 GiB.`;
    }
  }
  return null;
}

export function subnetGroupError(name: string, description: string, subnetAzs: string[]): string | null {
  const idErr = dbIdentifierError(name, "Subnet group name");
  if (idErr) return idErr;
  if (name.toLowerCase() === "default") return 'Subnet group name cannot be "default".';
  if (!description.trim()) return "Enter a description for the DB subnet group.";
  if (description.length > 255) return "Description must be 255 characters or fewer.";
  const distinctAzs = new Set(subnetAzs.filter(Boolean));
  if (subnetAzs.length < 2 || distinctAzs.size < 2) {
    return "Select subnets in at least two distinct Availability Zones.";
  }
  return null;
}

export function parameterGroupNameError(name: string): string | null {
  if (!name) return "Enter a parameter group name.";
  if (name.length > 255) return "Parameter group name must be 255 characters or fewer.";
  if (name.toLowerCase().startsWith("default.")) return 'Custom parameter group names can\'t start with "default.".';
  if (!/^[a-zA-Z][a-zA-Z0-9-]*$/.test(name)) {
    return "Parameter group name must start with a letter and contain only letters, digits, and hyphens.";
  }
  if (name.endsWith("-")) return "Parameter group name can't end with a hyphen.";
  if (name.includes("--")) return "Parameter group name can't contain two consecutive hyphens.";
  return null;
}

export function snapshotIdentifierError(id: string): string | null {
  return dbIdentifierError(id, "Snapshot identifier");
}

export function rdsTagsError(tags: TagPair[]): string | null {
  if (tags.length > 50) return "You can add at most 50 tags.";
  const seen = new Set<string>();
  for (const t of tags) {
    if (!t.key) return "Every tag needs a key.";
    if (t.key.length > 128) return "Tag keys must be 128 characters or fewer.";
    if (t.key.toLowerCase().startsWith("aws:")) return 'Tag keys can\'t start with "aws:".';
    if (t.value.length > 256) return "Tag values must be 256 characters or fewer.";
    if (seen.has(t.key)) return `Duplicate tag key "${t.key}".`;
    seen.add(t.key);
  }
  return null;
}

export function createDatabaseError(form: CreateDatabaseForm, checkConfirmPassword = true): string | null {
  if (!isKnownEngine(form.engine)) return "Choose a supported database engine.";
  const meta = ENGINES[form.engine];
  const idErr = dbIdentifierError(form.identifier, meta.isAurora ? "DB cluster identifier" : "DB instance identifier");
  if (idErr) return idErr;
  if (meta.isAurora) {
    const writerErr = dbIdentifierError(form.writerIdentifier, "Writer DB instance identifier");
    if (writerErr) return writerErr;
  }
  const userErr = masterUsernameError(form.masterUsername, form.engine);
  if (userErr) return userErr;
  if (form.credentialsMode === "self-managed") {
    const pwErr = masterPasswordError(form.masterPassword);
    if (pwErr) return pwErr;
    if (checkConfirmPassword && form.masterPassword !== form.confirmPassword) {
      return "Master password and confirmation do not match.";
    }
  }
  if (meta.isAurora && form.capacityMode === "serverless") {
    const acuErr = acuRangeError(form.minAcu, form.maxAcu);
    if (acuErr) return acuErr;
  }
  if (!meta.isAurora) {
    const storErr = storageError(form.allocatedStorage, form.enableStorageAutoscaling, form.maxAllocatedStorage, form.storageType);
    if (storErr) return storErr;
  }
  if (form.creationMethod === "standard") {
    const pErr = portError(form.port);
    if (pErr) return pErr;
    const dbErr = initialDbNameError(form.initialDbName);
    if (dbErr) return dbErr;
    if (form.securityGroupMode === "create" && !form.newSecurityGroupName.trim()) {
      return "Enter a name for the new VPC security group.";
    }
    if (!Number.isInteger(form.backupRetentionPeriod) || form.backupRetentionPeriod < 0 || form.backupRetentionPeriod > 35) {
      return "Backup retention period must be between 0 and 35 days.";
    }
  }
  return rdsTagsError(form.tags);
}
