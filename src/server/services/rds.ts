import "server-only";
import {
  AuthorizeSecurityGroupIngressCommand,
  CreateSecurityGroupCommand,
  DescribeSecurityGroupsCommand,
  DescribeSubnetsCommand,
  DescribeVpcsCommand,
} from "@aws-sdk/client-ec2";
import {
  AddTagsToResourceCommand,
  CreateDBClusterCommand,
  CreateDBInstanceCommand,
  CreateDBSubnetGroupCommand,
  DeleteDBClusterCommand,
  DeleteDBInstanceCommand,
  DescribeDBClusterParameterGroupsCommand,
  DescribeDBClustersCommand,
  DescribeDBClusterSnapshotsCommand,
  DescribeDBEngineVersionsCommand,
  DescribeDBInstancesCommand,
  DescribeDBParameterGroupsCommand,
  DescribeDBSnapshotsCommand,
  DescribeDBSubnetGroupsCommand,
  FailoverDBClusterCommand,
  ListTagsForResourceCommand,
  ModifyDBClusterCommand,
  ModifyDBInstanceCommand,
  RebootDBInstanceCommand,
  RemoveTagsFromResourceCommand,
  StartDBClusterCommand,
  StartDBInstanceCommand,
  StopDBClusterCommand,
  StopDBInstanceCommand,
  type DBCluster,
  type DBInstance,
  type DBSubnetGroup,
  type RDSClient,
  type Tag,
} from "@aws-sdk/client-rds";
import {
  buildDatabaseRows,
  ENGINE_ORDER,
  ENGINES,
  isKnownEngine,
  type CreateDatabaseForm,
  type DatabaseRow,
  type DbClusterDetails,
  type DbClusterSummary,
  type DbInstanceDetails,
  type DbInstanceSummary,
  type EngineVersionOption,
  type ParameterGroupSummary,
  type RdsCreateOptions,
  type RdsEngine,
  type SubnetGroupSummary,
  type TagPair,
} from "@/lib/rds";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import { listCustomerKeys } from "@/server/services/dynamodb-extras";
import type { Target } from "@/server/services/s3";

export const rds = (t: Target): Promise<RDSClient> => getClient("rds", t.port, t.region);
const iso = (d?: Date) => d?.toISOString();
const tagsOf = (tags?: Tag[]): TagPair[] => (tags ?? []).map((x) => ({ key: x.Key ?? "", value: x.Value ?? "" }));
const sdkTags = (tags: TagPair[]): Tag[] => tags.map((x) => ({ Key: x.key, Value: x.value }));

export async function rdsPages<T>(fetch: (marker?: string) => Promise<{ items?: T[]; next?: string }>): Promise<T[]> {
  const out: T[] = [];
  let marker: string | undefined;
  do {
    const page = await fetch(marker);
    out.push(...(page.items ?? []));
    marker = page.next;
  } while (marker);
  return out;
}

export function normalizeSubnetGroup(g: DBSubnetGroup, defaultVpcId?: string, knownVpcIds?: Set<string>): SubnetGroupSummary {
  const rawVpc = g.VpcId ?? "";
  // On a fresh aws-emulator, "default" may carry a placeholder VPC ID before the first DB is created.
  const vpcId = g.DBSubnetGroupName === "default" && defaultVpcId && (!rawVpc || (knownVpcIds && !knownVpcIds.has(rawVpc))) ? defaultVpcId : rawVpc;
  return {
    name: g.DBSubnetGroupName ?? "",
    arn: g.DBSubnetGroupArn ?? "",
    description: g.DBSubnetGroupDescription ?? "",
    status: g.SubnetGroupStatus ?? "",
    vpcId,
    subnets: (g.Subnets ?? []).map((s) => ({
      id: s.SubnetIdentifier ?? "",
      az: s.SubnetAvailabilityZone?.Name ?? "",
      status: s.SubnetStatus ?? "",
    })),
  };
}

function toClusterSummary(c: DBCluster, tags?: TagPair[]): DbClusterSummary {
  return {
    id: c.DBClusterIdentifier ?? "",
    arn: c.DBClusterArn ?? "",
    resourceId: c.DbClusterResourceId,
    engine: c.Engine ?? "",
    engineVersion: c.EngineVersion ?? "",
    status: c.Status ?? "unknown",
    endpoint: c.Endpoint,
    readerEndpoint: c.ReaderEndpoint,
    port: c.Port,
    databaseName: c.DatabaseName,
    masterUsername: c.MasterUsername,
    masterSecretArn: c.MasterUserSecret?.SecretArn,
    masterSecretStatus: c.MasterUserSecret?.SecretStatus,
    httpEndpointEnabled: Boolean(c.HttpEndpointEnabled),
    serverlessV2:
      c.ServerlessV2ScalingConfiguration &&
      typeof c.ServerlessV2ScalingConfiguration.MinCapacity === "number" &&
      typeof c.ServerlessV2ScalingConfiguration.MaxCapacity === "number"
        ? {
            minCapacity: c.ServerlessV2ScalingConfiguration.MinCapacity,
            maxCapacity: c.ServerlessV2ScalingConfiguration.MaxCapacity,
          }
        : undefined,
    multiAz: Boolean(c.MultiAZ),
    vpcId: undefined,
    subnetGroup: c.DBSubnetGroup,
    securityGroups: (c.VpcSecurityGroups ?? []).map((g) => ({ id: g.VpcSecurityGroupId ?? "", status: g.Status ?? "" })),
    parameterGroup: c.DBClusterParameterGroup,
    backupRetentionPeriod: c.BackupRetentionPeriod ?? 0,
    preferredBackupWindow: c.PreferredBackupWindow,
    preferredMaintenanceWindow: c.PreferredMaintenanceWindow,
    storageEncrypted: Boolean(c.StorageEncrypted),
    kmsKeyId: c.KmsKeyId,
    deletionProtection: Boolean(c.DeletionProtection),
    copyTagsToSnapshot: Boolean(c.CopyTagsToSnapshot),
    logExports: c.EnabledCloudwatchLogsExports ?? [],
    earliestRestorableTime: iso(c.EarliestRestorableTime),
    latestRestorableTime: iso(c.LatestRestorableTime),
    createdAt: iso(c.ClusterCreateTime),
    members: (c.DBClusterMembers ?? []).map((m) => ({
      id: m.DBInstanceIdentifier ?? "",
      isWriter: Boolean(m.IsClusterWriter),
      promotionTier: m.PromotionTier,
      parameterGroupStatus: m.DBClusterParameterGroupStatus,
    })),
    tags: tags ?? tagsOf(c.TagList),
  };
}

function toInstanceSummary(i: DBInstance, tags?: TagPair[]): DbInstanceSummary {
  return {
    id: i.DBInstanceIdentifier ?? "",
    arn: i.DBInstanceArn ?? "",
    resourceId: i.DbiResourceId,
    clusterId: i.DBClusterIdentifier,
    engine: i.Engine ?? "",
    engineVersion: i.EngineVersion ?? "",
    status: i.DBInstanceStatus ?? "unknown",
    instanceClass: i.DBInstanceClass ?? "",
    endpoint: i.Endpoint?.Address,
    port: i.Endpoint?.Port ?? i.DbInstancePort,
    az: i.AvailabilityZone,
    multiAz: Boolean(i.MultiAZ),
    publiclyAccessible: Boolean(i.PubliclyAccessible),
    storageType: i.StorageType,
    allocatedStorage: i.AllocatedStorage,
    maxAllocatedStorage: i.MaxAllocatedStorage,
    storageEncrypted: Boolean(i.StorageEncrypted),
    kmsKeyId: i.KmsKeyId,
    vpcId: i.DBSubnetGroup?.VpcId,
    subnetGroup: i.DBSubnetGroup?.DBSubnetGroupName,
    subnets: (i.DBSubnetGroup?.Subnets ?? []).map((s) => ({
      id: s.SubnetIdentifier ?? "",
      az: s.SubnetAvailabilityZone?.Name ?? "",
      status: s.SubnetStatus ?? "",
    })),
    securityGroups: (i.VpcSecurityGroups ?? []).map((g) => ({ id: g.VpcSecurityGroupId ?? "", status: g.Status ?? "" })),
    parameterGroups: (i.DBParameterGroups ?? []).map((p) => ({ name: p.DBParameterGroupName ?? "", status: p.ParameterApplyStatus ?? "" })),
    databaseName: i.DBName,
    masterUsername: i.MasterUsername,
    masterSecretArn: i.MasterUserSecret?.SecretArn,
    masterSecretStatus: i.MasterUserSecret?.SecretStatus,
    backupRetentionPeriod: i.BackupRetentionPeriod ?? 0,
    preferredBackupWindow: i.PreferredBackupWindow,
    preferredMaintenanceWindow: i.PreferredMaintenanceWindow,
    autoMinorVersionUpgrade: Boolean(i.AutoMinorVersionUpgrade),
    deletionProtection: Boolean(i.DeletionProtection),
    copyTagsToSnapshot: Boolean(i.CopyTagsToSnapshot),
    logExports: i.EnabledCloudwatchLogsExports ?? [],
    licenseModel: i.LicenseModel,
    caIdentifier: i.CertificateDetails?.CAIdentifier ?? i.CACertificateIdentifier,
    createdAt: iso(i.InstanceCreateTime),
    tags: tags ?? tagsOf(i.TagList),
  };
}

// ---------- Overview & Dashboard ----------

export async function countDbInstances(t: Target): Promise<number> {
  const client = await rds(t);
  const all = await rdsPages(async (Marker) => {
    const r = await client.send(new DescribeDBInstancesCommand({ Marker }));
    return { items: r.DBInstances, next: r.Marker };
  });
  return all.length;
}

export async function rdsDashboard(t: Target) {
  const client = await rds(t);
  const safe = <T,>(p: Promise<T>, fallback: T) => p.catch(() => fallback);
  const [clusters, instances, dbSnaps, clusterSnaps, subnetGroups, dbPgs, clusterPgs] = await Promise.all([
    safe(
      rdsPages(async (Marker) => {
        const r = await client.send(new DescribeDBClustersCommand({ Marker }));
        return { items: r.DBClusters, next: r.Marker };
      }),
      [],
    ),
    safe(
      rdsPages(async (Marker) => {
        const r = await client.send(new DescribeDBInstancesCommand({ Marker }));
        return { items: r.DBInstances, next: r.Marker };
      }),
      [],
    ),
    safe(
      rdsPages(async (Marker) => {
        const r = await client.send(new DescribeDBSnapshotsCommand({ Marker }));
        return { items: r.DBSnapshots, next: r.Marker };
      }),
      [],
    ),
    safe(
      rdsPages(async (Marker) => {
        const r = await client.send(new DescribeDBClusterSnapshotsCommand({ Marker }));
        return { items: r.DBClusterSnapshots, next: r.Marker };
      }),
      [],
    ),
    safe(
      rdsPages(async (Marker) => {
        const r = await client.send(new DescribeDBSubnetGroupsCommand({ Marker }));
        return { items: r.DBSubnetGroups, next: r.Marker };
      }),
      [],
    ),
    safe(
      rdsPages(async (Marker) => {
        const r = await client.send(new DescribeDBParameterGroupsCommand({ Marker }));
        return { items: r.DBParameterGroups, next: r.Marker };
      }),
      [],
    ),
    safe(
      rdsPages(async (Marker) => {
        const r = await client.send(new DescribeDBClusterParameterGroupsCommand({ Marker }));
        return { items: r.DBClusterParameterGroups, next: r.Marker };
      }),
      [],
    ),
  ]);
  const allSnaps = [...dbSnaps.map((s) => s.SnapshotType ?? ""), ...clusterSnaps.map((s) => s.SnapshotType ?? "")];
  return {
    runningInstances: instances.filter((i) => i.DBInstanceStatus === "available").length,
    instances: instances.length,
    clusters: clusters.length,
    manualSnapshots: allSnaps.filter((s) => s === "manual").length,
    systemSnapshots: allSnaps.filter((s) => s !== "manual").length,
    subnetGroups: subnetGroups.length,
    parameterGroups: dbPgs.length + clusterPgs.length,
  };
}

// ---------- Databases List & Details ----------

export async function listDatabases(t: Target): Promise<{ clusters: DbClusterSummary[]; instances: DbInstanceSummary[]; rows: DatabaseRow[] }> {
  const client = await rds(t);
  const [rawClusters, rawInstances, rawSubnetGroups] = await Promise.all([
    rdsPages(async (Marker) => {
      const r = await client.send(new DescribeDBClustersCommand({ Marker }));
      return { items: r.DBClusters, next: r.Marker };
    }),
    rdsPages(async (Marker) => {
      const r = await client.send(new DescribeDBInstancesCommand({ Marker }));
      return { items: r.DBInstances, next: r.Marker };
    }),
    rdsPages(async (Marker) => {
      const r = await client.send(new DescribeDBSubnetGroupsCommand({ Marker }));
      return { items: r.DBSubnetGroups, next: r.Marker };
    }).catch(() => []),
  ]);

  const subnetVpc = new Map(rawSubnetGroups.map((g) => [g.DBSubnetGroupName ?? "", g.VpcId]));
  const clusters = rawClusters.map((c) => {
    const s = toClusterSummary(c);
    if (!s.vpcId && s.subnetGroup) s.vpcId = subnetVpc.get(s.subnetGroup);
    return s;
  });
  const writerByCluster = new Map<string, Set<string>>();
  for (const c of clusters) {
    writerByCluster.set(c.id, new Set(c.members.filter((m) => m.isWriter).map((m) => m.id)));
  }
  const instances = rawInstances.map((i) => {
    const s = toInstanceSummary(i);
    if (s.clusterId) s.isClusterWriter = writerByCluster.get(s.clusterId)?.has(s.id) ?? false;
    return s;
  });
  return { clusters, instances, rows: buildDatabaseRows(clusters, instances) };
}

export async function getCluster(t: Target, id: string): Promise<{ cluster: DbClusterDetails; members: DbInstanceSummary[] }> {
  const client = await rds(t);
  const res = await client.send(new DescribeDBClustersCommand({ DBClusterIdentifier: id }));
  const raw = res.DBClusters?.[0];
  if (!raw) throw new HttpError(404, "DBClusterNotFoundFault", `DB cluster '${id}' not found.`);

  const [tagRes, allInstances, subnetGroups] = await Promise.all([
    raw.DBClusterArn ? client.send(new ListTagsForResourceCommand({ ResourceName: raw.DBClusterArn })).catch(() => null) : null,
    rdsPages(async (Marker) => {
      const r = await client.send(new DescribeDBInstancesCommand({ Marker }));
      return { items: r.DBInstances, next: r.Marker };
    }),
    raw.DBSubnetGroup
      ? client.send(new DescribeDBSubnetGroupsCommand({ DBSubnetGroupName: raw.DBSubnetGroup })).catch(() => null)
      : null,
  ]);

  const cluster = toClusterSummary(raw, tagRes ? tagsOf(tagRes.TagList) : undefined);
  const writerIds = new Set(cluster.members.filter((m) => m.isWriter).map((m) => m.id));
  const members = allInstances
    .filter((i) => i.DBClusterIdentifier === id)
    .map((i) => {
      const s = toInstanceSummary(i);
      s.isClusterWriter = writerIds.has(s.id);
      return s;
    })
    .sort((a, b) => (a.isClusterWriter ? 0 : 1) - (b.isClusterWriter ? 0 : 1) || a.id.localeCompare(b.id));

  cluster.vpcId = members[0]?.vpcId ?? subnetGroups?.DBSubnetGroups?.[0]?.VpcId;
  return { cluster, members };
}

export async function getInstance(t: Target, id: string): Promise<DbInstanceDetails> {
  const client = await rds(t);
  const res = await client.send(new DescribeDBInstancesCommand({ DBInstanceIdentifier: id }));
  const raw = res.DBInstances?.[0];
  if (!raw) throw new HttpError(404, "DBInstanceNotFound", `DB instance '${id}' not found.`);
  const [tagRes, clusterRes] = await Promise.all([
    raw.DBInstanceArn ? client.send(new ListTagsForResourceCommand({ ResourceName: raw.DBInstanceArn })).catch(() => null) : null,
    raw.DBClusterIdentifier
      ? client.send(new DescribeDBClustersCommand({ DBClusterIdentifier: raw.DBClusterIdentifier })).catch(() => null)
      : null,
  ]);
  const details = toInstanceSummary(raw, tagRes ? tagsOf(tagRes.TagList) : undefined);
  const cluster = clusterRes?.DBClusters?.[0];
  if (cluster) {
    details.isClusterWriter = Boolean(cluster.DBClusterMembers?.some((m) => m.DBInstanceIdentifier === id && m.IsClusterWriter));
  }
  return details;
}

// ---------- Create & Modify Options ----------

export async function listCreateOptions(t: Target): Promise<RdsCreateOptions> {
  const client = await rds(t);
  const ec2 = await getClient("ec2", t.port, t.region);

  const [allVersions, defaultByEngine, vpcsRes, subnetsRes, sgsRes, subGroupsRaw, dbPgsRaw, clusterPgsRaw, kmsKeys] = await Promise.all([
    // Never pass DefaultOnly: true without Engine — aws-emulator rejects that combination.
    rdsPages(async (Marker) => {
      const r = await client.send(new DescribeDBEngineVersionsCommand({ Marker }));
      return { items: r.DBEngineVersions, next: r.Marker };
    }).catch(() => []),
    Promise.all(
      ENGINE_ORDER.map(async (eng) => {
        const r = await client.send(new DescribeDBEngineVersionsCommand({ Engine: eng, DefaultOnly: true })).catch(() => null);
        return [eng, r?.DBEngineVersions?.[0]?.EngineVersion ?? ENGINES[eng].defaultVersion] as const;
      }),
    ),
    ec2.send(new DescribeVpcsCommand({})).catch(() => ({ Vpcs: [] })),
    ec2.send(new DescribeSubnetsCommand({})).catch(() => ({ Subnets: [] })),
    ec2.send(new DescribeSecurityGroupsCommand({})).catch(() => ({ SecurityGroups: [] })),
    rdsPages(async (Marker) => {
      const r = await client.send(new DescribeDBSubnetGroupsCommand({ Marker }));
      return { items: r.DBSubnetGroups, next: r.Marker };
    }).catch(() => []),
    rdsPages(async (Marker) => {
      const r = await client.send(new DescribeDBParameterGroupsCommand({ Marker }));
      return { items: r.DBParameterGroups, next: r.Marker };
    }).catch(() => []),
    rdsPages(async (Marker) => {
      const r = await client.send(new DescribeDBClusterParameterGroupsCommand({ Marker }));
      return { items: r.DBClusterParameterGroups, next: r.Marker };
    }).catch(() => []),
    listCustomerKeys(t).catch(() => []),
  ]);

  const defaults = new Map(defaultByEngine);
  const engines: Record<RdsEngine, EngineVersionOption[]> = {
    "aurora-postgresql": [],
    "aurora-mysql": [],
    postgres: [],
    mysql: [],
    mariadb: [],
  };

  for (const v of allVersions) {
    const eng = v.Engine ?? "";
    if (!isKnownEngine(eng) || !v.EngineVersion) continue;
    engines[eng].push({
      engine: eng,
      version: v.EngineVersion,
      family: v.DBParameterGroupFamily ?? ENGINES[eng].defaultFamily,
      description: v.DBEngineVersionDescription,
      isDefault: v.EngineVersion === defaults.get(eng),
    });
  }

  for (const eng of ENGINE_ORDER) {
    if (engines[eng].length === 0) {
      engines[eng].push({
        engine: eng,
        version: defaults.get(eng) ?? ENGINES[eng].defaultVersion,
        family: ENGINES[eng].defaultFamily,
        isDefault: true,
      });
    } else {
      // Show newest / default versions first.
      engines[eng].sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0) || b.version.localeCompare(a.version, undefined, { numeric: true }));
    }
  }

  const tagName = (tags?: { Key?: string; Value?: string }[]) => tags?.find((x) => x.Key === "Name")?.Value ?? "";
  const vpcs = (vpcsRes.Vpcs ?? []).map((v) => ({
    id: v.VpcId ?? "",
    name: tagName(v.Tags),
    cidr: v.CidrBlock ?? "",
    isDefault: Boolean(v.IsDefault),
  }));
  const defaultVpcId = vpcs.find((v) => v.isDefault)?.id;
  const knownVpcIds = new Set(vpcs.map((v) => v.id));

  const subnets = (subnetsRes.Subnets ?? []).map((s) => ({
    id: s.SubnetId ?? "",
    vpcId: s.VpcId ?? "",
    az: s.AvailabilityZone ?? "",
    cidr: s.CidrBlock ?? "",
    name: tagName(s.Tags),
  }));
  const securityGroups = (sgsRes.SecurityGroups ?? []).map((g) => ({
    id: g.GroupId ?? "",
    name: g.GroupName ?? "",
    vpcId: g.VpcId ?? "",
    description: g.Description ?? "",
  }));
  const subnetGroups = subGroupsRaw.map((g) => normalizeSubnetGroup(g, defaultVpcId, knownVpcIds));
  const parameterGroups: ParameterGroupSummary[] = [
    ...dbPgsRaw.map((g) => ({
      key: `instance:${g.DBParameterGroupName}`,
      kind: "instance" as const,
      name: g.DBParameterGroupName ?? "",
      arn: g.DBParameterGroupArn ?? "",
      family: g.DBParameterGroupFamily ?? "",
      description: g.Description ?? "",
      isDefault: (g.DBParameterGroupName ?? "").startsWith("default."),
    })),
    ...clusterPgsRaw.map((g) => ({
      key: `cluster:${g.DBClusterParameterGroupName}`,
      kind: "cluster" as const,
      name: g.DBClusterParameterGroupName ?? "",
      arn: g.DBClusterParameterGroupArn ?? "",
      family: g.DBParameterGroupFamily ?? "",
      description: g.Description ?? "",
      isDefault: (g.DBClusterParameterGroupName ?? "").startsWith("default."),
    })),
  ];

  return { engines, vpcs, subnets, securityGroups, subnetGroups, parameterGroups, kmsKeys };
}

// ---------- Create, Add Reader, State, Modify, Delete, Tags ----------

export async function createDatabase(t: Target, form: CreateDatabaseForm) {
  const client = await rds(t);
  const ec2 = await getClient("ec2", t.port, t.region);
  const meta = ENGINES[form.engine];

  // 1. Resolve VPC security groups
  let securityGroupIds = form.securityGroupIds.filter(Boolean);
  if (form.creationMethod === "standard" && form.securityGroupMode === "create" && form.vpcId) {
    const createdSg = await ec2.send(
      new CreateSecurityGroupCommand({
        GroupName: form.newSecurityGroupName.trim(),
        VpcId: form.vpcId,
        Description: "Created by Port9297 Aurora and RDS wizard",
      }),
    );
    if (createdSg.GroupId) {
      await ec2
        .send(
          new AuthorizeSecurityGroupIngressCommand({
            GroupId: createdSg.GroupId,
            IpPermissions: [{ IpProtocol: "tcp", FromPort: form.port, ToPort: form.port, IpRanges: [{ CidrIp: "0.0.0.0/0" }] }],
          }),
        )
        .catch(() => {});
      securityGroupIds = [createdSg.GroupId];
    }
  }

  // 2. Resolve DB subnet group
  let dbSubnetGroupName: string | undefined;
  if (form.subnetGroupName === "automatic" || form.subnetGroupName === "default" || !form.subnetGroupName) {
    if (form.vpcId) {
      const vpcsRes = await ec2.send(new DescribeVpcsCommand({ VpcIds: [form.vpcId] })).catch(() => ({ Vpcs: [] }));
      const isDefaultVpc = Boolean(vpcsRes.Vpcs?.[0]?.IsDefault);
      if (!isDefaultVpc) {
        const existingGroups = await rdsPages(async (Marker) => {
          const r = await client.send(new DescribeDBSubnetGroupsCommand({ Marker }));
          return { items: r.DBSubnetGroups, next: r.Marker };
        }).catch(() => []);
        const match = existingGroups.find((g) => g.VpcId === form.vpcId);
        if (match?.DBSubnetGroupName) {
          dbSubnetGroupName = match.DBSubnetGroupName;
        } else {
          const subRes = await ec2.send(new DescribeSubnetsCommand({ Filters: [{ Name: "vpc-id", Values: [form.vpcId] }] }));
          const subs = subRes.Subnets ?? [];
          const azs = new Set(subs.map((s) => s.AvailabilityZone).filter(Boolean));
          if (subs.length < 2 || azs.size < 2) {
            throw new HttpError(400, "ValidationException", "RDS requires subnets in at least two Availability Zones in the selected VPC.");
          }
          const autoName = `rds-${form.vpcId}`;
          await client.send(
            new CreateDBSubnetGroupCommand({
              DBSubnetGroupName: autoName,
              DBSubnetGroupDescription: `Automatic DB subnet group for ${form.vpcId}`,
              SubnetIds: subs.map((s) => s.SubnetId!).filter(Boolean),
            }),
          );
          dbSubnetGroupName = autoName;
        }
      }
      // When isDefaultVpc is true, omit DBSubnetGroupName so aws-emulator binds and materializes "default".
    }
  } else {
    dbSubnetGroupName = form.subnetGroupName;
  }

  const tags = form.tags.length ? sdkTags(form.tags) : undefined;
  const creds =
    form.credentialsMode === "secrets-manager"
      ? {
          ManageMasterUserPassword: true,
          ...(form.masterUserKmsKeyId ? { MasterUserSecretKmsKeyId: form.masterUserKmsKeyId } : {}),
        }
      : { MasterUserPassword: form.masterPassword };

  if (meta.isAurora) {
    const clusterRes = await client.send(
      new CreateDBClusterCommand({
        DBClusterIdentifier: form.identifier,
        Engine: form.engine,
        EngineVersion: form.engineVersion || undefined,
        Port: form.creationMethod === "standard" ? form.port : meta.defaultPort,
        DatabaseName: form.initialDbName || undefined,
        MasterUsername: form.masterUsername,
        ...creds,
        EnableHttpEndpoint: form.enableDataApi,
        ...(form.capacityMode === "serverless"
          ? { ServerlessV2ScalingConfiguration: { MinCapacity: form.minAcu, MaxCapacity: form.maxAcu } }
          : {}),
        ...(securityGroupIds.length ? { VpcSecurityGroupIds: securityGroupIds } : {}),
        ...(dbSubnetGroupName ? { DBSubnetGroupName: dbSubnetGroupName } : {}),
        ...(form.clusterParameterGroup ? { DBClusterParameterGroupName: form.clusterParameterGroup } : {}),
        BackupRetentionPeriod: form.backupRetentionPeriod,
        StorageEncrypted: form.storageEncrypted,
        ...(form.storageEncrypted && form.kmsKeyId ? { KmsKeyId: form.kmsKeyId } : {}),
        ...(form.logExports.length ? { EnableCloudwatchLogsExports: form.logExports } : {}),
        DeletionProtection: form.deletionProtection,
        CopyTagsToSnapshot: true,
        Tags: tags,
      }),
    );

    const instanceClass = form.capacityMode === "serverless" ? "db.serverless" : form.instanceClass || "db.r6g.large";
    await client.send(
      new CreateDBInstanceCommand({
        DBInstanceIdentifier: form.writerIdentifier,
        DBClusterIdentifier: form.identifier,
        Engine: form.engine,
        EngineVersion: form.engineVersion || undefined,
        DBInstanceClass: instanceClass,
        PubliclyAccessible: form.publiclyAccessible,
        ...(form.instanceParameterGroup ? { DBParameterGroupName: form.instanceParameterGroup } : {}),
        AutoMinorVersionUpgrade: form.autoMinorVersionUpgrade,
        PromotionTier: 1,
        Tags: tags,
      }),
    );

    if (form.createReader) {
      await client.send(
        new CreateDBInstanceCommand({
          DBInstanceIdentifier: `${form.identifier}-reader-1`,
          DBClusterIdentifier: form.identifier,
          Engine: form.engine,
          EngineVersion: form.engineVersion || undefined,
          DBInstanceClass: instanceClass,
          PubliclyAccessible: form.publiclyAccessible,
          ...(form.instanceParameterGroup ? { DBParameterGroupName: form.instanceParameterGroup } : {}),
          AutoMinorVersionUpgrade: form.autoMinorVersionUpgrade,
          PromotionTier: 2,
          Tags: tags,
        }),
      );
    }

    return { kind: "cluster" as const, id: clusterRes.DBCluster?.DBClusterIdentifier ?? form.identifier };
  }

  const instRes = await client.send(
    new CreateDBInstanceCommand({
      DBInstanceIdentifier: form.identifier,
      Engine: form.engine,
      EngineVersion: form.engineVersion || undefined,
      DBInstanceClass: form.instanceClass || "db.t3.micro",
      AllocatedStorage: form.allocatedStorage,
      StorageType: form.storageType,
      ...(form.enableStorageAutoscaling ? { MaxAllocatedStorage: form.maxAllocatedStorage } : {}),
      MultiAZ: form.multiAz,
      PubliclyAccessible: form.publiclyAccessible,
      Port: form.creationMethod === "standard" ? form.port : meta.defaultPort,
      DBName: form.initialDbName || undefined,
      MasterUsername: form.masterUsername,
      ...creds,
      ...(securityGroupIds.length ? { VpcSecurityGroupIds: securityGroupIds } : {}),
      ...(dbSubnetGroupName ? { DBSubnetGroupName: dbSubnetGroupName } : {}),
      ...(form.instanceParameterGroup ? { DBParameterGroupName: form.instanceParameterGroup } : {}),
      BackupRetentionPeriod: form.backupRetentionPeriod,
      StorageEncrypted: form.storageEncrypted,
      ...(form.storageEncrypted && form.kmsKeyId ? { KmsKeyId: form.kmsKeyId } : {}),
      ...(form.logExports.length ? { EnableCloudwatchLogsExports: form.logExports } : {}),
      DeletionProtection: form.deletionProtection,
      AutoMinorVersionUpgrade: form.autoMinorVersionUpgrade,
      CopyTagsToSnapshot: true,
      Tags: tags,
    }),
  );

  return { kind: "instance" as const, id: instRes.DBInstance?.DBInstanceIdentifier ?? form.identifier };
}

export async function addReaderInstance(
  t: Target,
  input: { clusterId: string; instanceId: string; instanceClass: string; publiclyAccessible: boolean },
) {
  const client = await rds(t);
  const res = await client.send(new DescribeDBClustersCommand({ DBClusterIdentifier: input.clusterId }));
  const cluster = res.DBClusters?.[0];
  if (!cluster) throw new HttpError(404, "DBClusterNotFoundFault", `DB cluster '${input.clusterId}' not found.`);

  const created = await client.send(
    new CreateDBInstanceCommand({
      DBInstanceIdentifier: input.instanceId,
      DBClusterIdentifier: input.clusterId,
      Engine: cluster.Engine!,
      EngineVersion: cluster.EngineVersion,
      DBInstanceClass: input.instanceClass,
      PubliclyAccessible: input.publiclyAccessible,
      PromotionTier: 2,
    }),
  );
  return { id: created.DBInstance?.DBInstanceIdentifier ?? input.instanceId };
}

export async function changeDatabaseState(
  t: Target,
  input: { kind: "cluster" | "instance"; id: string; action: "start" | "stop" | "reboot" | "failover" },
) {
  const client = await rds(t);
  if (input.kind === "cluster") {
    if (input.action === "start") await client.send(new StartDBClusterCommand({ DBClusterIdentifier: input.id }));
    else if (input.action === "stop") await client.send(new StopDBClusterCommand({ DBClusterIdentifier: input.id }));
    else if (input.action === "failover") await client.send(new FailoverDBClusterCommand({ DBClusterIdentifier: input.id }));
    else throw new HttpError(400, "ValidationException", `Action "${input.action}" is not supported for a DB cluster.`);
  } else {
    if (input.action === "start") await client.send(new StartDBInstanceCommand({ DBInstanceIdentifier: input.id }));
    else if (input.action === "stop") await client.send(new StopDBInstanceCommand({ DBInstanceIdentifier: input.id }));
    else if (input.action === "reboot") await client.send(new RebootDBInstanceCommand({ DBInstanceIdentifier: input.id }));
    else throw new HttpError(400, "ValidationException", `Action "${input.action}" is not supported for a DB instance.`);
  }
}

export interface ModifyClusterInput {
  id: string;
  applyImmediately: boolean;
  serverlessV2?: { minCapacity: number; maxCapacity: number };
  masterUserPassword?: string;
  manageMasterUserPassword?: boolean;
  vpcSecurityGroupIds?: string[];
  parameterGroup?: string;
  enableHttpEndpoint?: boolean;
  backupRetentionPeriod?: number;
  deletionProtection?: boolean;
  enableLogTypes?: string[];
  disableLogTypes?: string[];
}

export async function modifyCluster(t: Target, input: ModifyClusterInput) {
  const client = await rds(t);
  const logConfig =
    input.enableLogTypes?.length || input.disableLogTypes?.length
      ? {
          ...(input.enableLogTypes?.length ? { EnableLogTypes: input.enableLogTypes } : {}),
          ...(input.disableLogTypes?.length ? { DisableLogTypes: input.disableLogTypes } : {}),
        }
      : undefined;

  await client.send(
    new ModifyDBClusterCommand({
      DBClusterIdentifier: input.id,
      ApplyImmediately: input.applyImmediately,
      ...(input.serverlessV2
        ? { ServerlessV2ScalingConfiguration: { MinCapacity: input.serverlessV2.minCapacity, MaxCapacity: input.serverlessV2.maxCapacity } }
        : {}),
      ...(input.manageMasterUserPassword === true
        ? { ManageMasterUserPassword: true }
        : input.masterUserPassword
          ? { MasterUserPassword: input.masterUserPassword }
          : {}),
      ...(input.vpcSecurityGroupIds?.length ? { VpcSecurityGroupIds: input.vpcSecurityGroupIds } : {}),
      ...(input.parameterGroup ? { DBClusterParameterGroupName: input.parameterGroup } : {}),
      ...(typeof input.enableHttpEndpoint === "boolean" ? { EnableHttpEndpoint: input.enableHttpEndpoint } : {}),
      ...(typeof input.backupRetentionPeriod === "number" ? { BackupRetentionPeriod: input.backupRetentionPeriod } : {}),
      ...(typeof input.deletionProtection === "boolean" ? { DeletionProtection: input.deletionProtection } : {}),
      ...(logConfig ? { CloudwatchLogsExportConfiguration: logConfig } : {}),
    }),
  );
}

export interface ModifyInstanceInput {
  id: string;
  applyImmediately: boolean;
  instanceClass?: string;
  allocatedStorage?: number;
  maxAllocatedStorage?: number;
  publiclyAccessible?: boolean;
  multiAz?: boolean;
  masterUserPassword?: string;
  manageMasterUserPassword?: boolean;
  vpcSecurityGroupIds?: string[];
  parameterGroup?: string;
  backupRetentionPeriod?: number;
  deletionProtection?: boolean;
  enableLogTypes?: string[];
  disableLogTypes?: string[];
}

export async function modifyInstance(t: Target, input: ModifyInstanceInput) {
  const client = await rds(t);
  const logConfig =
    input.enableLogTypes?.length || input.disableLogTypes?.length
      ? {
          ...(input.enableLogTypes?.length ? { EnableLogTypes: input.enableLogTypes } : {}),
          ...(input.disableLogTypes?.length ? { DisableLogTypes: input.disableLogTypes } : {}),
        }
      : undefined;

  await client.send(
    new ModifyDBInstanceCommand({
      DBInstanceIdentifier: input.id,
      ApplyImmediately: input.applyImmediately,
      ...(input.instanceClass ? { DBInstanceClass: input.instanceClass } : {}),
      ...(typeof input.allocatedStorage === "number" ? { AllocatedStorage: input.allocatedStorage } : {}),
      ...(typeof input.maxAllocatedStorage === "number" ? { MaxAllocatedStorage: input.maxAllocatedStorage } : {}),
      ...(typeof input.publiclyAccessible === "boolean" ? { PubliclyAccessible: input.publiclyAccessible } : {}),
      ...(typeof input.multiAz === "boolean" ? { MultiAZ: input.multiAz } : {}),
      ...(input.manageMasterUserPassword === true
        ? { ManageMasterUserPassword: true }
        : input.masterUserPassword
          ? { MasterUserPassword: input.masterUserPassword }
          : {}),
      ...(input.vpcSecurityGroupIds?.length ? { VpcSecurityGroupIds: input.vpcSecurityGroupIds } : {}),
      ...(input.parameterGroup ? { DBParameterGroupName: input.parameterGroup } : {}),
      ...(typeof input.backupRetentionPeriod === "number" ? { BackupRetentionPeriod: input.backupRetentionPeriod } : {}),
      ...(typeof input.deletionProtection === "boolean" ? { DeletionProtection: input.deletionProtection } : {}),
      ...(logConfig ? { CloudwatchLogsExportConfiguration: logConfig } : {}),
    }),
  );
}

export async function deleteDatabase(
  t: Target,
  input: { kind: "cluster" | "instance"; id: string; skipFinalSnapshot: boolean; finalSnapshotId?: string },
) {
  const client = await rds(t);
  if (input.kind === "cluster") {
    await client.send(
      new DeleteDBClusterCommand({
        DBClusterIdentifier: input.id,
        SkipFinalSnapshot: input.skipFinalSnapshot,
        ...(input.skipFinalSnapshot ? {} : { FinalDBClusterSnapshotIdentifier: input.finalSnapshotId }),
      }),
    );
    return;
  }

  // Aurora member DB instances cannot take FinalDBSnapshotIdentifier (cluster snapshots are cluster-level).
  const existing = await client.send(new DescribeDBInstancesCommand({ DBInstanceIdentifier: input.id })).catch(() => null);
  const isClusterMember = Boolean(existing?.DBInstances?.[0]?.DBClusterIdentifier);
  if (isClusterMember) {
    await client.send(new DeleteDBInstanceCommand({ DBInstanceIdentifier: input.id, SkipFinalSnapshot: true }));
    return;
  }

  await client.send(
    new DeleteDBInstanceCommand({
      DBInstanceIdentifier: input.id,
      SkipFinalSnapshot: input.skipFinalSnapshot,
      ...(input.skipFinalSnapshot ? {} : { FinalDBSnapshotIdentifier: input.finalSnapshotId }),
      DeleteAutomatedBackups: true,
    }),
  );
}

export async function updateRdsTags(t: Target, arn: string, tags: TagPair[]) {
  const client = await rds(t);
  const existing = await client.send(new ListTagsForResourceCommand({ ResourceName: arn }));
  const currentKeys = (existing.TagList ?? []).map((x) => x.Key!).filter(Boolean);
  const nextKeys = new Set(tags.map((x) => x.key));
  const remove = currentKeys.filter((k) => !nextKeys.has(k));
  if (remove.length) await client.send(new RemoveTagsFromResourceCommand({ ResourceName: arn, TagKeys: remove }));
  if (tags.length) await client.send(new AddTagsToResourceCommand({ ResourceName: arn, Tags: sdkTags(tags) }));
}
