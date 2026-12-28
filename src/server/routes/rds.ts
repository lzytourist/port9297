import "server-only";
import type { SourceType } from "@aws-sdk/client-rds";
import {
  acuRangeError,
  createDatabaseError,
  dbIdentifierError,
  defaultCreateDatabaseForm,
  isKnownEngine,
  masterPasswordError,
  parameterGroupNameError,
  rdsTagsError,
  snapshotIdentifierError,
  STORAGE_TYPES,
  type CreateDatabaseForm,
  type RdsEngine,
  type StorageType,
  type TagPair,
} from "@/lib/rds";
import { HttpError } from "@/server/http";
import { obj } from "@/server/routes/sqs";
import type { ModifyClusterInput, ModifyInstanceInput } from "@/server/services/rds";

export { obj };

const bad = (message: string) => new HttpError(400, "ValidationException", message);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const check = <T,>(value: T, problem: string | null): T => {
  if (problem) throw bad(problem);
  return value;
};

export function idQueryParam(request: Request, name = "id", what = "DB identifier"): string {
  const value = new URL(request.url).searchParams.get(name) ?? "";
  return check(value, dbIdentifierError(value, what));
}

export function kindParam(v: unknown): "cluster" | "instance" {
  if (v !== "cluster" && v !== "instance") throw bad('Specify kind "cluster" or "instance".');
  return v;
}

export function rdsTagsParam(v: unknown): TagPair[] {
  const tags = Array.isArray(v) ? v.map((x) => ({ key: str(obj(x).key), value: str(obj(x).value) })) : [];
  return check(tags, rdsTagsError(tags));
}

export function arnParam(v: unknown): string {
  const arn = str(v);
  if (!arn.startsWith("arn:aws:rds:")) throw bad("Provide a valid RDS resource ARN.");
  return arn;
}

export function createDatabaseParam(v: unknown): CreateDatabaseForm {
  const x = obj(v);
  const rawEngine = str(x.engine);
  const engine: RdsEngine = isKnownEngine(rawEngine) ? rawEngine : "aurora-postgresql";
  const d = defaultCreateDatabaseForm(engine);
  const storageRaw = str(x.storageType);
  const storageType: StorageType = STORAGE_TYPES.some((s) => s.value === storageRaw) ? (storageRaw as StorageType) : d.storageType;

  const form: CreateDatabaseForm = {
    creationMethod: x.creationMethod === "easy" ? "easy" : "standard",
    engine,
    engineVersion: str(x.engineVersion) || d.engineVersion,
    template: x.template === "production" || x.template === "freetier" ? x.template : "devtest",
    identifier: str(x.identifier),
    writerIdentifier: str(x.writerIdentifier) || `${str(x.identifier)}-instance-1`,
    createReader: x.createReader === true,
    masterUsername: str(x.masterUsername),
    credentialsMode: x.credentialsMode === "secrets-manager" ? "secrets-manager" : "self-managed",
    masterPassword: str(x.masterPassword),
    confirmPassword: str(x.confirmPassword),
    masterUserKmsKeyId: str(x.masterUserKmsKeyId),
    capacityMode: x.capacityMode === "provisioned" ? "provisioned" : "serverless",
    minAcu: num(x.minAcu, d.minAcu),
    maxAcu: num(x.maxAcu, d.maxAcu),
    instanceClass: str(x.instanceClass) || d.instanceClass,
    storageType,
    allocatedStorage: num(x.allocatedStorage, d.allocatedStorage),
    enableStorageAutoscaling: x.enableStorageAutoscaling === true,
    maxAllocatedStorage: num(x.maxAllocatedStorage, d.maxAllocatedStorage),
    multiAz: x.multiAz === true,
    vpcId: str(x.vpcId),
    subnetGroupName: str(x.subnetGroupName) || "automatic",
    publiclyAccessible: x.publiclyAccessible === true,
    securityGroupMode: x.securityGroupMode === "create" ? "create" : "existing",
    securityGroupIds: strs(x.securityGroupIds),
    newSecurityGroupName: str(x.newSecurityGroupName),
    port: num(x.port, d.port),
    enableDataApi: typeof x.enableDataApi === "boolean" ? x.enableDataApi : d.enableDataApi,
    initialDbName: str(x.initialDbName),
    clusterParameterGroup: str(x.clusterParameterGroup),
    instanceParameterGroup: str(x.instanceParameterGroup),
    backupRetentionPeriod: num(x.backupRetentionPeriod, d.backupRetentionPeriod),
    storageEncrypted: x.storageEncrypted !== false,
    kmsKeyId: str(x.kmsKeyId),
    logExports: strs(x.logExports),
    autoMinorVersionUpgrade: x.autoMinorVersionUpgrade !== false,
    deletionProtection: x.deletionProtection === true,
    tags: Array.isArray(x.tags) ? x.tags.map((t) => ({ key: str(obj(t).key), value: str(obj(t).value) })) : [],
  };

  return check(form, createDatabaseError(form, false));
}

export function addReaderParam(v: unknown) {
  const x = obj(v);
  const clusterId = check(str(x.clusterId), dbIdentifierError(str(x.clusterId), "DB cluster identifier"));
  const instanceId = check(str(x.instanceId), dbIdentifierError(str(x.instanceId), "Reader DB instance identifier"));
  const instanceClass = str(x.instanceClass);
  if (!instanceClass) throw bad("Choose a DB instance class.");
  return { clusterId, instanceId, instanceClass, publiclyAccessible: x.publiclyAccessible === true };
}

export function stateActionParam(v: unknown, allowed: readonly ("start" | "stop" | "reboot" | "failover")[]) {
  const action = str(v) as "start" | "stop" | "reboot" | "failover";
  if (!allowed.includes(action)) throw bad(`Action must be one of: ${allowed.join(", ")}.`);
  return action;
}

export function modifyClusterParam(v: unknown): ModifyClusterInput {
  const x = obj(v);
  const id = check(str(x.id), dbIdentifierError(str(x.id), "DB cluster identifier"));
  let serverlessV2: { minCapacity: number; maxCapacity: number } | undefined;
  if (x.serverlessV2 && typeof x.serverlessV2 === "object") {
    const sv2 = obj(x.serverlessV2);
    const min = num(sv2.minCapacity, -1);
    const max = num(sv2.maxCapacity, -1);
    check(min, acuRangeError(min, max));
    serverlessV2 = { minCapacity: min, maxCapacity: max };
  }
  const masterUserPassword = str(x.masterUserPassword) || undefined;
  if (masterUserPassword) check(masterUserPassword, masterPasswordError(masterUserPassword));
  return {
    id,
    applyImmediately: x.applyImmediately !== false,
    serverlessV2,
    masterUserPassword,
    manageMasterUserPassword: typeof x.manageMasterUserPassword === "boolean" ? x.manageMasterUserPassword : undefined,
    vpcSecurityGroupIds: Array.isArray(x.vpcSecurityGroupIds) ? strs(x.vpcSecurityGroupIds) : undefined,
    parameterGroup: str(x.parameterGroup) || undefined,
    enableHttpEndpoint: typeof x.enableHttpEndpoint === "boolean" ? x.enableHttpEndpoint : undefined,
    backupRetentionPeriod: typeof x.backupRetentionPeriod === "number" ? x.backupRetentionPeriod : undefined,
    deletionProtection: typeof x.deletionProtection === "boolean" ? x.deletionProtection : undefined,
    enableLogTypes: Array.isArray(x.enableLogTypes) ? strs(x.enableLogTypes) : undefined,
    disableLogTypes: Array.isArray(x.disableLogTypes) ? strs(x.disableLogTypes) : undefined,
  };
}

export function modifyInstanceParam(v: unknown): ModifyInstanceInput {
  const x = obj(v);
  const id = check(str(x.id), dbIdentifierError(str(x.id), "DB instance identifier"));
  const masterUserPassword = str(x.masterUserPassword) || undefined;
  if (masterUserPassword) check(masterUserPassword, masterPasswordError(masterUserPassword));
  return {
    id,
    applyImmediately: x.applyImmediately !== false,
    instanceClass: str(x.instanceClass) || undefined,
    allocatedStorage: typeof x.allocatedStorage === "number" ? x.allocatedStorage : undefined,
    maxAllocatedStorage: typeof x.maxAllocatedStorage === "number" ? x.maxAllocatedStorage : undefined,
    publiclyAccessible: typeof x.publiclyAccessible === "boolean" ? x.publiclyAccessible : undefined,
    multiAz: typeof x.multiAz === "boolean" ? x.multiAz : undefined,
    masterUserPassword,
    manageMasterUserPassword: typeof x.manageMasterUserPassword === "boolean" ? x.manageMasterUserPassword : undefined,
    vpcSecurityGroupIds: Array.isArray(x.vpcSecurityGroupIds) ? strs(x.vpcSecurityGroupIds) : undefined,
    parameterGroup: str(x.parameterGroup) || undefined,
    backupRetentionPeriod: typeof x.backupRetentionPeriod === "number" ? x.backupRetentionPeriod : undefined,
    deletionProtection: typeof x.deletionProtection === "boolean" ? x.deletionProtection : undefined,
    enableLogTypes: Array.isArray(x.enableLogTypes) ? strs(x.enableLogTypes) : undefined,
    disableLogTypes: Array.isArray(x.disableLogTypes) ? strs(x.disableLogTypes) : undefined,
  };
}

export function deleteDatabaseQuery(request: Request) {
  const params = new URL(request.url).searchParams;
  const id = check(params.get("id") ?? "", dbIdentifierError(params.get("id") ?? "", "DB identifier"));
  const skipFinalSnapshot = params.get("skipFinal") !== "false";
  const finalSnapshotId = params.get("finalSnapshotId") ?? "";
  if (!skipFinalSnapshot) check(finalSnapshotId, snapshotIdentifierError(finalSnapshotId));
  return { id, skipFinalSnapshot, finalSnapshotId: skipFinalSnapshot ? undefined : finalSnapshotId };
}

export function executeSqlParam(v: unknown) {
  const x = obj(v);
  const resourceArn = str(x.resourceArn);
  const secretArn = str(x.secretArn);
  const sql = str(x.sql).trim();
  if (!resourceArn.startsWith("arn:aws:rds:")) throw bad("Choose an Aurora DB cluster.");
  if (!secretArn.startsWith("arn:aws:secretsmanager:")) throw bad("Choose a Secrets Manager secret ARN.");
  if (!sql) throw bad("Enter a SQL statement to run.");
  return {
    resourceArn,
    secretArn,
    database: str(x.database).trim() || undefined,
    schema: str(x.schema).trim() || undefined,
    sql,
  };
}

export function createQuerySecretParam(v: unknown) {
  const x = obj(v);
  const name = str(x.name).trim();
  const username = str(x.username).trim();
  const password = str(x.password);
  if (!name || name.length > 256) throw bad("Enter a secret name.");
  if (!username) throw bad("Enter a database username.");
  if (!password) throw bad("Enter a database password.");
  return { name, username, password, description: str(x.description).trim() || undefined };
}

export function createSnapshotParam(v: unknown) {
  const x = obj(v);
  const kind = kindParam(x.kind);
  const sourceId = check(str(x.sourceId), dbIdentifierError(str(x.sourceId), kind === "cluster" ? "DB cluster identifier" : "DB instance identifier"));
  const snapshotId = check(str(x.snapshotId), snapshotIdentifierError(str(x.snapshotId)));
  return { kind, sourceId, snapshotId };
}

export function restoreSnapshotParam(v: unknown) {
  const x = obj(v);
  const kind = kindParam(x.kind);
  const snapshotId = check(str(x.snapshotId), snapshotIdentifierError(str(x.snapshotId)));
  const targetId = check(str(x.targetId), dbIdentifierError(str(x.targetId), kind === "cluster" ? "DB cluster identifier" : "DB instance identifier"));
  return {
    kind,
    snapshotId,
    targetId,
    instanceClass: str(x.instanceClass) || undefined,
    publiclyAccessible: x.publiclyAccessible === true,
    enableDataApi: x.enableDataApi !== false,
  };
}

export function subnetGroupParam(v: unknown, mode: "create" | "edit") {
  const x = obj(v);
  const name = str(x.name).trim();
  if (mode === "create") {
    check(name, dbIdentifierError(name, "Subnet group name"));
    if (name.toLowerCase() === "default") throw bad('Subnet group name cannot be "default".');
  } else if (!name) {
    throw bad("Choose a DB subnet group.");
  }
  const description = str(x.description).trim();
  if (!description) throw bad("Enter a description.");
  const subnetIds = strs(x.subnetIds);
  if (subnetIds.length < 2) throw bad("Select at least two subnets across two Availability Zones.");
  return { mode, name, description, subnetIds };
}

export function createParameterGroupParam(v: unknown) {
  const x = obj(v);
  const kind = kindParam(x.kind);
  const name = check(str(x.name).trim(), parameterGroupNameError(str(x.name).trim()));
  const family = str(x.family).trim();
  const description = str(x.description).trim();
  if (!family) throw bad("Choose a parameter group family.");
  if (!description) throw bad("Enter a description.");
  return { kind, name, family, description };
}

export function modifyParametersParam(v: unknown) {
  const x = obj(v);
  const kind = kindParam(x.kind);
  const name = str(x.name).trim();
  if (!name) throw bad("Specify a parameter group name.");
  const parameters = (Array.isArray(x.parameters) ? x.parameters : []).map((p) => {
    const r = obj(p);
    const pName = str(r.name).trim();
    if (!pName) throw bad("Every modified parameter needs a name.");
    const applyMethod: "immediate" | "pending-reboot" = r.applyMethod === "immediate" ? "immediate" : "pending-reboot";
    return { name: pName, value: str(r.value), applyMethod };
  });
  if (!parameters.length) throw bad("Modify at least one parameter.");
  return { kind, name, parameters };
}

const SOURCE_TYPES = new Set<SourceType>(["db-instance", "db-cluster", "db-parameter-group", "db-security-group", "db-snapshot", "db-cluster-snapshot"]);

export function eventsQueryParam(request: Request) {
  const params = new URL(request.url).searchParams;
  const rawType = params.get("sourceType") ?? "";
  const sourceType = SOURCE_TYPES.has(rawType as SourceType) ? (rawType as SourceType) : undefined;
  const sourceId = params.get("sourceId")?.trim() || undefined;
  const rawDur = Number(params.get("duration") ?? "1440");
  const durationMinutes = Number.isFinite(rawDur) && rawDur >= 15 && rawDur <= 20160 ? Math.round(rawDur) : 1440;
  return { sourceType, sourceId, durationMinutes };
}

export function hoursQueryParam(request: Request): number {
  const raw = Number(new URL(request.url).searchParams.get("hours") ?? "1");
  return Number.isFinite(raw) && raw >= 1 && raw <= 168 ? raw : 1;
}
