import "server-only";
import { GetMetricDataCommand, type MetricDataQuery } from "@aws-sdk/client-cloudwatch";
import { DescribeVpcsCommand } from "@aws-sdk/client-ec2";
import {
  CreateDBClusterParameterGroupCommand,
  CreateDBClusterSnapshotCommand,
  CreateDBInstanceCommand,
  CreateDBParameterGroupCommand,
  CreateDBSnapshotCommand,
  CreateDBSubnetGroupCommand,
  DeleteDBClusterParameterGroupCommand,
  DeleteDBClusterSnapshotCommand,
  DeleteDBParameterGroupCommand,
  DeleteDBSnapshotCommand,
  DeleteDBSubnetGroupCommand,
  DescribeDBClusterParameterGroupsCommand,
  DescribeDBClusterParametersCommand,
  DescribeDBClustersCommand,
  DescribeDBClusterSnapshotsCommand,
  DescribeDBLogFilesCommand,
  DescribeDBParameterGroupsCommand,
  DescribeDBParametersCommand,
  DescribeDBSnapshotsCommand,
  DescribeDBSubnetGroupsCommand,
  DescribeEventsCommand,
  DownloadDBLogFilePortionCommand,
  ModifyDBClusterCommand,
  ModifyDBClusterParameterGroupCommand,
  ModifyDBParameterGroupCommand,
  ModifyDBSubnetGroupCommand,
  ResetDBClusterParameterGroupCommand,
  ResetDBParameterGroupCommand,
  RestoreDBClusterFromSnapshotCommand,
  RestoreDBInstanceFromDBSnapshotCommand,
  type Parameter,
  type SourceType,
} from "@aws-sdk/client-rds";
import { ExecuteStatementCommand } from "@aws-sdk/client-rds-data";
import { CreateSecretCommand, ListSecretsCommand } from "@aws-sdk/client-secrets-manager";
import {
  normalizeQueryResult,
  type DbLogFile,
  type DbParameter,
  type ParameterGroupSummary,
  type RdsEvent,
  type SnapshotSummary,
  type SqlQueryResult,
  type SubnetGroupSummary,
} from "@/lib/rds";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { MetricSeries } from "@/server/services/dynamodb-extras";
import { normalizeSubnetGroup, rds, rdsPages } from "@/server/services/rds";
import type { Target } from "@/server/services/s3";

const iso = (d?: Date) => d?.toISOString();

// ---------- Query Editor (RDS Data API + Secrets Manager) ----------

export async function listQueryTargets(t: Target) {
  const [rdsClient, smClient] = await Promise.all([rds(t), getClient("secretsmanager", t.port, t.region)]);
  const [clusters, secrets] = await Promise.all([
    rdsPages(async (Marker) => {
      const r = await rdsClient.send(new DescribeDBClustersCommand({ Marker }));
      return { items: r.DBClusters, next: r.Marker };
    }),
    smClient.send(new ListSecretsCommand({ MaxResults: 100 })).catch(() => ({ SecretList: [] })),
  ]);

  return {
    clusters: clusters
      .map((c) => ({
        id: c.DBClusterIdentifier ?? "",
        arn: c.DBClusterArn ?? "",
        engine: c.Engine ?? "",
        engineVersion: c.EngineVersion ?? "",
        status: c.Status ?? "",
        databaseName: c.DatabaseName ?? "",
        httpEndpointEnabled: Boolean(c.HttpEndpointEnabled),
        masterUsername: c.MasterUsername ?? "",
        masterSecretArn: c.MasterUserSecret?.SecretArn ?? "",
        masterSecretStatus: c.MasterUserSecret?.SecretStatus ?? "",
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    secrets: (secrets.SecretList ?? [])
      .map((s) => ({
        name: s.Name ?? "",
        arn: s.ARN ?? "",
        description: s.Description ?? "",
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export async function executeSql(
  t: Target,
  input: { resourceArn: string; secretArn: string; database?: string; schema?: string; sql: string },
): Promise<SqlQueryResult> {
  const dataClient = await getClient("rdsData", t.port, t.region);
  const res = await dataClient.send(
    new ExecuteStatementCommand({
      resourceArn: input.resourceArn,
      secretArn: input.secretArn,
      ...(input.database ? { database: input.database } : {}),
      ...(input.schema ? { schema: input.schema } : {}),
      sql: input.sql,
      includeResultMetadata: true,
    }),
  );
  return normalizeQueryResult({
    columnMetadata: res.columnMetadata,
    records: res.records as Record<string, unknown>[][] | undefined,
    numberOfRecordsUpdated: res.numberOfRecordsUpdated,
    generatedFields: res.generatedFields as Record<string, unknown>[] | undefined,
  });
}

export async function createQuerySecret(
  t: Target,
  input: { name: string; username: string; password: string; description?: string },
) {
  const sm = await getClient("secretsmanager", t.port, t.region);
  const res = await sm.send(
    new CreateSecretCommand({
      Name: input.name,
      Description: input.description || "Database credentials for Aurora RDS Query Editor",
      SecretString: JSON.stringify({ username: input.username, password: input.password }),
    }),
  );
  return { arn: res.ARN ?? "", name: res.Name ?? input.name };
}

// ---------- Snapshots ----------

export async function listSnapshots(t: Target): Promise<SnapshotSummary[]> {
  const client = await rds(t);
  const [dbSnaps, clusterSnaps] = await Promise.all([
    rdsPages(async (Marker) => {
      const r = await client.send(new DescribeDBSnapshotsCommand({ Marker }));
      return { items: r.DBSnapshots, next: r.Marker };
    }),
    rdsPages(async (Marker) => {
      const r = await client.send(new DescribeDBClusterSnapshotsCommand({ Marker }));
      return { items: r.DBClusterSnapshots, next: r.Marker };
    }),
  ]);

  const out: SnapshotSummary[] = [
    ...dbSnaps.map((s) => ({
      key: `instance:${s.DBSnapshotIdentifier}`,
      kind: "instance" as const,
      id: s.DBSnapshotIdentifier ?? "",
      sourceId: s.DBInstanceIdentifier ?? "",
      snapshotType: s.SnapshotType ?? "manual",
      engine: s.Engine ?? "",
      engineVersion: s.EngineVersion ?? "",
      status: s.Status ?? "unknown",
      allocatedStorage: s.AllocatedStorage,
      percentProgress: s.PercentProgress,
      encrypted: Boolean(s.Encrypted),
      vpcId: s.VpcId,
      createdAt: iso(s.SnapshotCreateTime),
      arn: s.DBSnapshotArn ?? "",
    })),
    ...clusterSnaps.map((s) => ({
      key: `cluster:${s.DBClusterSnapshotIdentifier}`,
      kind: "cluster" as const,
      id: s.DBClusterSnapshotIdentifier ?? "",
      sourceId: s.DBClusterIdentifier ?? "",
      snapshotType: s.SnapshotType ?? "manual",
      engine: s.Engine ?? "",
      engineVersion: s.EngineVersion ?? "",
      status: s.Status ?? "unknown",
      allocatedStorage: s.AllocatedStorage,
      percentProgress: s.PercentProgress,
      encrypted: Boolean(s.StorageEncrypted),
      vpcId: s.VpcId,
      createdAt: iso(s.SnapshotCreateTime),
      arn: s.DBClusterSnapshotArn ?? "",
    })),
  ];

  return out.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || a.id.localeCompare(b.id));
}

export async function createSnapshot(t: Target, input: { kind: "cluster" | "instance"; sourceId: string; snapshotId: string }) {
  const client = await rds(t);
  if (input.kind === "cluster") {
    const r = await client.send(
      new CreateDBClusterSnapshotCommand({
        DBClusterIdentifier: input.sourceId,
        DBClusterSnapshotIdentifier: input.snapshotId,
      }),
    );
    return { id: r.DBClusterSnapshot?.DBClusterSnapshotIdentifier ?? input.snapshotId };
  }
  const r = await client.send(
    new CreateDBSnapshotCommand({
      DBInstanceIdentifier: input.sourceId,
      DBSnapshotIdentifier: input.snapshotId,
    }),
  );
  return { id: r.DBSnapshot?.DBSnapshotIdentifier ?? input.snapshotId };
}

export async function restoreSnapshot(
  t: Target,
  input: {
    kind: "cluster" | "instance";
    snapshotId: string;
    targetId: string;
    instanceClass?: string;
    publiclyAccessible?: boolean;
    enableDataApi?: boolean;
  },
) {
  const client = await rds(t);
  if (input.kind === "instance") {
    const r = await client.send(
      new RestoreDBInstanceFromDBSnapshotCommand({
        DBInstanceIdentifier: input.targetId,
        DBSnapshotIdentifier: input.snapshotId,
        ...(input.instanceClass ? { DBInstanceClass: input.instanceClass } : {}),
        ...(typeof input.publiclyAccessible === "boolean" ? { PubliclyAccessible: input.publiclyAccessible } : {}),
      }),
    );
    return { kind: "instance" as const, id: r.DBInstance?.DBInstanceIdentifier ?? input.targetId };
  }

  const snapRes = await client.send(new DescribeDBClusterSnapshotsCommand({ DBClusterSnapshotIdentifier: input.snapshotId }));
  const snap = snapRes.DBClusterSnapshots?.[0];
  if (!snap) throw new HttpError(404, "DBClusterSnapshotNotFoundFault", `DB cluster snapshot '${input.snapshotId}' not found.`);

  const r = await client.send(
    new RestoreDBClusterFromSnapshotCommand({
      DBClusterIdentifier: input.targetId,
      SnapshotIdentifier: input.snapshotId,
      Engine: snap.Engine!,
      EngineVersion: snap.EngineVersion,
      ...(input.instanceClass === "db.serverless" || !input.instanceClass
        ? { ServerlessV2ScalingConfiguration: { MinCapacity: 0.5, MaxCapacity: 16 } }
        : {}),
    }),
  );

  if (input.enableDataApi ?? true) {
    await client
      .send(
        new ModifyDBClusterCommand({
          DBClusterIdentifier: input.targetId,
          EnableHttpEndpoint: true,
          ApplyImmediately: true,
        }),
      )
      .catch(() => {});
  }

  await client.send(
    new CreateDBInstanceCommand({
      DBInstanceIdentifier: `${input.targetId}-instance-1`,
      DBClusterIdentifier: input.targetId,
      Engine: snap.Engine!,
      EngineVersion: snap.EngineVersion,
      DBInstanceClass: input.instanceClass || "db.serverless",
      PubliclyAccessible: input.publiclyAccessible ?? false,
    }),
  );

  return { kind: "cluster" as const, id: r.DBCluster?.DBClusterIdentifier ?? input.targetId };
}

export async function deleteSnapshot(t: Target, input: { kind: "cluster" | "instance"; snapshotId: string }) {
  const client = await rds(t);
  if (input.kind === "cluster") {
    await client.send(new DeleteDBClusterSnapshotCommand({ DBClusterSnapshotIdentifier: input.snapshotId }));
  } else {
    await client.send(new DeleteDBSnapshotCommand({ DBSnapshotIdentifier: input.snapshotId }));
  }
}

// ---------- Subnet Groups ----------

export async function listSubnetGroups(t: Target): Promise<SubnetGroupSummary[]> {
  const [client, ec2] = await Promise.all([rds(t), getClient("ec2", t.port, t.region)]);
  const [raw, vpcsRes] = await Promise.all([
    rdsPages(async (Marker) => {
      const r = await client.send(new DescribeDBSubnetGroupsCommand({ Marker }));
      return { items: r.DBSubnetGroups, next: r.Marker };
    }),
    ec2.send(new DescribeVpcsCommand({})).catch(() => ({ Vpcs: [] })),
  ]);
  const vpcs = vpcsRes.Vpcs ?? [];
  const defaultVpcId = vpcs.find((v) => v.IsDefault)?.VpcId;
  const knownVpcIds = new Set(vpcs.map((v) => v.VpcId!).filter(Boolean));
  return raw.map((g) => normalizeSubnetGroup(g, defaultVpcId, knownVpcIds)).sort((a, b) => a.name.localeCompare(b.name));
}

export async function saveSubnetGroup(
  t: Target,
  input: { mode: "create" | "edit"; name: string; description: string; subnetIds: string[] },
) {
  const client = await rds(t);
  if (input.mode === "create") {
    await client.send(
      new CreateDBSubnetGroupCommand({
        DBSubnetGroupName: input.name,
        DBSubnetGroupDescription: input.description,
        SubnetIds: input.subnetIds,
      }),
    );
  } else {
    await client.send(
      new ModifyDBSubnetGroupCommand({
        DBSubnetGroupName: input.name,
        DBSubnetGroupDescription: input.description,
        SubnetIds: input.subnetIds,
      }),
    );
  }
}

export async function deleteSubnetGroup(t: Target, name: string) {
  const client = await rds(t);
  await client.send(new DeleteDBSubnetGroupCommand({ DBSubnetGroupName: name }));
}

// ---------- Parameter Groups ----------

function toParam(p: Parameter): DbParameter {
  return {
    name: p.ParameterName ?? "",
    value: p.ParameterValue ?? "",
    allowedValues: p.AllowedValues,
    dataType: p.DataType ?? "",
    applyType: p.ApplyType ?? "",
    applyMethod: p.ApplyMethod ?? (p.ApplyType === "dynamic" ? "immediate" : "pending-reboot"),
    isModifiable: Boolean(p.IsModifiable),
    source: p.Source ?? "",
    description: p.Description ?? "",
  };
}

export async function listParameterGroups(t: Target): Promise<ParameterGroupSummary[]> {
  const client = await rds(t);
  const [dbPgs, clusterPgs] = await Promise.all([
    rdsPages(async (Marker) => {
      const r = await client.send(new DescribeDBParameterGroupsCommand({ Marker }));
      return { items: r.DBParameterGroups, next: r.Marker };
    }),
    rdsPages(async (Marker) => {
      const r = await client.send(new DescribeDBClusterParameterGroupsCommand({ Marker }));
      return { items: r.DBClusterParameterGroups, next: r.Marker };
    }),
  ]);

  const out: ParameterGroupSummary[] = [
    ...dbPgs.map((g) => ({
      key: `instance:${g.DBParameterGroupName}`,
      kind: "instance" as const,
      name: g.DBParameterGroupName ?? "",
      arn: g.DBParameterGroupArn ?? "",
      family: g.DBParameterGroupFamily ?? "",
      description: g.Description ?? "",
      isDefault: (g.DBParameterGroupName ?? "").startsWith("default."),
    })),
    ...clusterPgs.map((g) => ({
      key: `cluster:${g.DBClusterParameterGroupName}`,
      kind: "cluster" as const,
      name: g.DBClusterParameterGroupName ?? "",
      arn: g.DBClusterParameterGroupArn ?? "",
      family: g.DBParameterGroupFamily ?? "",
      description: g.Description ?? "",
      isDefault: (g.DBClusterParameterGroupName ?? "").startsWith("default."),
    })),
  ];

  // Show custom parameter groups first, then default ones.
  return out.sort((a, b) => (a.isDefault ? 1 : 0) - (b.isDefault ? 1 : 0) || a.name.localeCompare(b.name));
}

export async function getParameterGroup(t: Target, input: { kind: "instance" | "cluster"; name: string }) {
  const client = await rds(t);
  const MAX_PARAMS = 250;

  if (input.kind === "cluster") {
    const groupRes = await client.send(new DescribeDBClusterParameterGroupsCommand({ DBClusterParameterGroupName: input.name }));
    const g = groupRes.DBClusterParameterGroups?.[0];
    if (!g) throw new HttpError(404, "DBParameterGroupNotFound", `Cluster parameter group '${input.name}' not found.`);

    const params: DbParameter[] = [];
    let marker: string | undefined;
    do {
      const r = await client.send(
        new DescribeDBClusterParametersCommand({ DBClusterParameterGroupName: input.name, MaxRecords: 100, Marker: marker }),
      );
      params.push(...(r.Parameters ?? []).map(toParam));
      marker = r.Marker;
    } while (marker && params.length < MAX_PARAMS);

    return {
      group: {
        key: `cluster:${g.DBClusterParameterGroupName}`,
        kind: "cluster" as const,
        name: g.DBClusterParameterGroupName ?? input.name,
        arn: g.DBClusterParameterGroupArn ?? "",
        family: g.DBParameterGroupFamily ?? "",
        description: g.Description ?? "",
        isDefault: (g.DBClusterParameterGroupName ?? "").startsWith("default."),
      },
      parameters: params,
      truncated: Boolean(marker),
    };
  }

  const groupRes = await client.send(new DescribeDBParameterGroupsCommand({ DBParameterGroupName: input.name }));
  const g = groupRes.DBParameterGroups?.[0];
  if (!g) throw new HttpError(404, "DBParameterGroupNotFound", `DB parameter group '${input.name}' not found.`);

  const params: DbParameter[] = [];
  let marker: string | undefined;
  do {
    const r = await client.send(
      new DescribeDBParametersCommand({ DBParameterGroupName: input.name, MaxRecords: 100, Marker: marker }),
    );
    params.push(...(r.Parameters ?? []).map(toParam));
    marker = r.Marker;
  } while (marker && params.length < MAX_PARAMS);

  return {
    group: {
      key: `instance:${g.DBParameterGroupName}`,
      kind: "instance" as const,
      name: g.DBParameterGroupName ?? input.name,
      arn: g.DBParameterGroupArn ?? "",
      family: g.DBParameterGroupFamily ?? "",
      description: g.Description ?? "",
      isDefault: (g.DBParameterGroupName ?? "").startsWith("default."),
    },
    parameters: params,
    truncated: Boolean(marker),
  };
}

export async function createParameterGroup(
  t: Target,
  input: { kind: "instance" | "cluster"; name: string; family: string; description: string },
) {
  const client = await rds(t);
  if (input.kind === "cluster") {
    await client.send(
      new CreateDBClusterParameterGroupCommand({
        DBClusterParameterGroupName: input.name,
        DBParameterGroupFamily: input.family,
        Description: input.description,
      }),
    );
  } else {
    await client.send(
      new CreateDBParameterGroupCommand({
        DBParameterGroupName: input.name,
        DBParameterGroupFamily: input.family,
        Description: input.description,
      }),
    );
  }
}

export async function modifyParameterGroup(
  t: Target,
  input: { kind: "instance" | "cluster"; name: string; parameters: { name: string; value: string; applyMethod: "immediate" | "pending-reboot" }[] },
) {
  const client = await rds(t);
  const sdkParams: Parameter[] = input.parameters.map((p) => ({
    ParameterName: p.name,
    ParameterValue: p.value,
    ApplyMethod: p.applyMethod,
  }));
  if (input.kind === "cluster") {
    await client.send(new ModifyDBClusterParameterGroupCommand({ DBClusterParameterGroupName: input.name, Parameters: sdkParams }));
  } else {
    await client.send(new ModifyDBParameterGroupCommand({ DBParameterGroupName: input.name, Parameters: sdkParams }));
  }
}

export async function resetParameterGroup(t: Target, input: { kind: "instance" | "cluster"; name: string; parameterNames?: string[] }) {
  const client = await rds(t);
  const resetAll = !input.parameterNames?.length;
  const params = resetAll ? undefined : input.parameterNames!.map((n) => ({ ParameterName: n, ApplyMethod: "pending-reboot" as const }));
  if (input.kind === "cluster") {
    await client.send(
      new ResetDBClusterParameterGroupCommand({
        DBClusterParameterGroupName: input.name,
        ResetAllParameters: resetAll,
        ...(params ? { Parameters: params } : {}),
      }),
    );
  } else {
    await client.send(
      new ResetDBParameterGroupCommand({
        DBParameterGroupName: input.name,
        ResetAllParameters: resetAll,
        ...(params ? { Parameters: params } : {}),
      }),
    );
  }
}

export async function deleteParameterGroup(t: Target, input: { kind: "instance" | "cluster"; name: string }) {
  const client = await rds(t);
  if (input.kind === "cluster") {
    await client.send(new DeleteDBClusterParameterGroupCommand({ DBClusterParameterGroupName: input.name }));
  } else {
    await client.send(new DeleteDBParameterGroupCommand({ DBParameterGroupName: input.name }));
  }
}

// ---------- Events, Logs & CloudWatch Metrics ----------

export async function listEvents(
  t: Target,
  input: { sourceType?: SourceType; sourceId?: string; durationMinutes?: number },
): Promise<RdsEvent[]> {
  const client = await rds(t);
  const events = await rdsPages(async (Marker) => {
    const r = await client.send(
      new DescribeEventsCommand({
        ...(input.sourceType ? { SourceType: input.sourceType } : {}),
        ...(input.sourceId ? { SourceIdentifier: input.sourceId } : {}),
        Duration: input.durationMinutes ?? 1440,
        Marker,
      }),
    );
    return { items: r.Events, next: r.Marker };
  });
  return events
    .map((e) => ({
      date: iso(e.Date),
      sourceId: e.SourceIdentifier ?? "",
      sourceType: e.SourceType ?? "",
      categories: e.EventCategories ?? [],
      message: e.Message ?? "",
    }))
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
}

export async function listLogFiles(t: Target, instanceId: string): Promise<DbLogFile[]> {
  const client = await rds(t);
  const files = await rdsPages(async (Marker) => {
    const r = await client.send(new DescribeDBLogFilesCommand({ DBInstanceIdentifier: instanceId, Marker }));
    return { items: r.DescribeDBLogFiles, next: r.Marker };
  });
  return files
    .map((f) => ({
      name: f.LogFileName ?? "",
      lastWritten: f.LastWritten ? new Date(f.LastWritten).toISOString() : undefined,
      size: f.Size ?? 0,
    }))
    .sort((a, b) => (b.lastWritten ?? "").localeCompare(a.lastWritten ?? "") || a.name.localeCompare(b.name));
}

export async function downloadLogFile(t: Target, instanceId: string, logFileName: string) {
  const client = await rds(t);
  const r = await client.send(
    new DownloadDBLogFilePortionCommand({
      DBInstanceIdentifier: instanceId,
      LogFileName: logFileName,
      NumberOfLines: 500,
    }),
  );
  return {
    logFileName,
    content: r.LogFileData ?? "",
    additionalDataPending: Boolean(r.AdditionalDataPending),
  };
}

export async function getRdsMetrics(t: Target, input: { kind: "cluster" | "instance"; id: string; hours: number }) {
  const cw = await getClient("cloudwatch", t.port, t.region);
  const end = new Date();
  const start = new Date(end.getTime() - input.hours * 3600_000);
  const period = input.hours <= 3 ? 60 : input.hours <= 24 ? 300 : 3600;
  const dimName = input.kind === "cluster" ? "DBClusterIdentifier" : "DBInstanceIdentifier";

  const defs = [
    { group: "cpu", id: "cpu", metric: "CPUUtilization", label: "CPU utilization" },
    { group: "connections", id: "conn", metric: "DatabaseConnections", label: "Database connections" },
    { group: "memory", id: "mem", metric: "FreeableMemory", label: "Freeable memory" },
    { group: "storage", id: "stor", metric: "FreeStorageSpace", label: "Free storage space" },
    { group: "readIops", id: "riops", metric: "ReadIOPS", label: "Read IOPS" },
    { group: "writeIops", id: "wiops", metric: "WriteIOPS", label: "Write IOPS" },
    { group: "serverlessCapacity", id: "acu", metric: "ServerlessDatabaseCapacity", label: "Serverless capacity (ACU)" },
  ] as const;

  const queries: MetricDataQuery[] = defs.map((d) => ({
    Id: d.id,
    MetricStat: {
      Metric: { Namespace: "AWS/RDS", MetricName: d.metric, Dimensions: [{ Name: dimName, Value: input.id }] },
      Period: period,
      Stat: "Average",
    },
  }));

  const res = await cw
    .send(new GetMetricDataCommand({ StartTime: start, EndTime: end, MetricDataQueries: queries }))
    .catch(() => ({ MetricDataResults: [] }));

  const out: Record<string, MetricSeries[]> = {
    cpu: [],
    connections: [],
    memory: [],
    storage: [],
    readIops: [],
    writeIops: [],
    serverlessCapacity: [],
  };

  for (const d of defs) {
    const r = res.MetricDataResults?.find((x) => x.Id === d.id);
    const points = (r?.Timestamps ?? [])
      .map((ts, i) => ({ x: ts.toISOString(), y: r!.Values![i] }))
      .sort((a, b) => a.x.localeCompare(b.x));
    if (points.length) out[d.group].push({ id: d.id, label: d.label, points });
  }

  return out;
}
