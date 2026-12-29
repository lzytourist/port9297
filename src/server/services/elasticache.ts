import "server-only";
import net from "node:net";
import tls from "node:tls";
import {
  AddTagsToResourceCommand,
  CreateCacheClusterCommand,
  CreateCacheParameterGroupCommand,
  CreateCacheSubnetGroupCommand,
  CreateReplicationGroupCommand,
  CreateServerlessCacheCommand,
  CreateServerlessCacheSnapshotCommand,
  CreateSnapshotCommand,
  DeleteCacheClusterCommand,
  DeleteCacheParameterGroupCommand,
  DeleteCacheSubnetGroupCommand,
  DeleteReplicationGroupCommand,
  DeleteServerlessCacheCommand,
  DeleteServerlessCacheSnapshotCommand,
  DeleteSnapshotCommand,
  DescribeCacheClustersCommand,
  DescribeCacheEngineVersionsCommand,
  DescribeCacheParameterGroupsCommand,
  DescribeCacheSubnetGroupsCommand,
  DescribeEventsCommand,
  DescribeReplicationGroupsCommand,
  DescribeServerlessCacheSnapshotsCommand,
  DescribeServerlessCachesCommand,
  DescribeSnapshotsCommand,
  ListTagsForResourceCommand,
  ModifyCacheClusterCommand,
  ModifyReplicationGroupCommand,
  ModifyServerlessCacheCommand,
  RebootCacheClusterCommand,
  RemoveTagsFromResourceCommand,
  type CacheCluster,
  type ElastiCacheClient,
  type Endpoint,
  type ReplicationGroup,
  type ServerlessCache,
} from "@aws-sdk/client-elasticache";
import {
  encodeRespCommand,
  formatRespValue,
  parseRespFrame,
  tokenizeRedisCommand,
  type CacheEndpoint,
  type CacheKind,
  type CacheParameterGroupItem,
  type CacheSnapshotItem,
  type CacheSubnetGroupItem,
  type CommandExecutionResult,
  type ElastiCacheEngine,
  type ElasticacheEventItem,
  type ElasticacheResourceItem,
  type RespValue,
  type TagPair,
} from "@/lib/elasticache";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";

type Target = { port: number; region: string };
const ec = (t: Target) => getClient("elasticache", t.port, t.region);
const iso = (d?: Date) => (d ? d.toISOString() : undefined);

function toEndpoint(ep?: Endpoint): CacheEndpoint | undefined {
  if (!ep?.Address || !ep.Port) return undefined;
  return { address: ep.Address, port: ep.Port };
}

function toReplicationGroupItem(rg: ReplicationGroup, tags: TagPair[] = []): ElasticacheResourceItem {
  const firstGroup = rg.NodeGroups?.[0];
  const primary = toEndpoint(firstGroup?.PrimaryEndpoint) ?? toEndpoint(rg.ConfigurationEndpoint);
  const reader = toEndpoint(firstGroup?.ReaderEndpoint);
  return {
    kind: "replication-group",
    id: rg.ReplicationGroupId ?? "",
    arn: rg.ARN ?? "",
    engine: rg.Engine ?? "valkey",
    engineVersion: rg.ClusterEnabled ? "cluster-mode" : "standalone",
    status: rg.Status ?? "unknown",
    description: rg.Description ?? "",
    nodeType: rg.CacheNodeType,
    nodeCount: rg.MemberClusters?.length ?? 1,
    primaryEndpoint: primary,
    readerEndpoint: reader,
    multiAz: rg.MultiAZ,
    automaticFailover: rg.AutomaticFailover,
    transitEncryption: rg.TransitEncryptionEnabled,
    atRestEncryption: rg.AtRestEncryptionEnabled,
    snapshotRetentionLimit: rg.SnapshotRetentionLimit ?? 0,
    securityGroupIds: [],
    createdAt: iso(rg.ReplicationGroupCreateTime),
    memberClusters: rg.MemberClusters ?? [],
    tags,
  };
}

function toServerlessItem(sc: ServerlessCache, tags: TagPair[] = []): ElasticacheResourceItem {
  return {
    kind: "serverless",
    id: sc.ServerlessCacheName ?? "",
    arn: sc.ARN ?? "",
    engine: sc.Engine ?? "valkey",
    engineVersion: sc.FullEngineVersion || sc.MajorEngineVersion || "",
    status: sc.Status ?? "unknown",
    description: (sc.Description ?? "").trim(),
    nodeCount: 1,
    primaryEndpoint: toEndpoint(sc.Endpoint),
    readerEndpoint: toEndpoint(sc.ReaderEndpoint),
    transitEncryption: true,
    atRestEncryption: true,
    snapshotRetentionLimit: sc.SnapshotRetentionLimit ?? 0,
    securityGroupIds: sc.SecurityGroupIds ?? [],
    createdAt: iso(sc.CreateTime),
    memberClusters: [],
    tags,
  };
}

function toClusterItem(c: CacheCluster, tags: TagPair[] = []): ElasticacheResourceItem {
  const primary = toEndpoint(c.ConfigurationEndpoint) ?? toEndpoint(c.CacheNodes?.[0]?.Endpoint);
  return {
    kind: "cache-cluster",
    id: c.CacheClusterId ?? "",
    arn: c.ARN ?? "",
    engine: c.Engine ?? "memcached",
    engineVersion: c.EngineVersion ?? "",
    status: c.CacheClusterStatus ?? "unknown",
    description: "",
    nodeType: c.CacheNodeType,
    nodeCount: c.NumCacheNodes ?? c.CacheNodes?.length ?? 1,
    primaryEndpoint: primary,
    transitEncryption: c.TransitEncryptionEnabled,
    atRestEncryption: c.AtRestEncryptionEnabled,
    snapshotRetentionLimit: c.SnapshotRetentionLimit ?? 0,
    subnetGroupName: c.CacheSubnetGroupName,
    securityGroupIds: (c.SecurityGroups ?? []).map((s) => s.SecurityGroupId ?? "").filter(Boolean),
    createdAt: iso(c.CacheClusterCreateTime),
    memberClusters: [],
    tags,
  };
}

async function readTags(client: ElastiCacheClient, arn: string): Promise<TagPair[]> {
  if (!arn) return [];
  try {
    const res = await client.send(new ListTagsForResourceCommand({ ResourceName: arn }));
    return (res.TagList ?? [])
      .filter((t) => Boolean(t.Key))
      .map((t) => ({ key: t.Key!, value: t.Value ?? "" }))
      .sort((a, b) => a.key.localeCompare(b.key));
  } catch {
    return [];
  }
}

async function replaceTags(client: ElastiCacheClient, arn: string, tags: TagPair[]) {
  const current = await readTags(client, arn);
  const keep = new Set(tags.map((x) => x.key));
  const remove = current.map((x) => x.key).filter((k) => !keep.has(k));
  if (remove.length) {
    await client.send(new RemoveTagsFromResourceCommand({ ResourceName: arn, TagKeys: remove }));
  }
  if (tags.length) {
    await client.send(
      new AddTagsToResourceCommand({
        ResourceName: arn,
        Tags: tags.map((x) => ({ Key: x.key, Value: x.value })),
      }),
    );
  }
}

// ---------- Caches (Replication Groups + Serverless + Standalone Cache Clusters) ----------

export async function listCaches(t: Target): Promise<ElasticacheResourceItem[]> {
  const client = await ec(t);
  const [rgRes, scRes, ccRes] = await Promise.all([
    client.send(new DescribeReplicationGroupsCommand({})).catch(() => null),
    client.send(new DescribeServerlessCachesCommand({})).catch(() => null),
    client.send(new DescribeCacheClustersCommand({ ShowCacheNodeInfo: true })).catch(() => null),
  ]);

  const rgs = (rgRes?.ReplicationGroups ?? []).map((rg) => toReplicationGroupItem(rg));
  const serverless = (scRes?.ServerlessCaches ?? []).map((sc) => toServerlessItem(sc));
  // Standalone clusters only: member clusters of a replication group have ReplicationGroupId set.
  const standalone = (ccRes?.CacheClusters ?? [])
    .filter((c) => !c.ReplicationGroupId)
    .map((c) => toClusterItem(c));

  return [...rgs, ...serverless, ...standalone].sort((a, b) => a.id.localeCompare(b.id));
}

export async function countCaches(t: Target): Promise<number> {
  return (await listCaches(t)).length;
}

export async function getCache(t: Target, kind: CacheKind, id: string): Promise<ElasticacheResourceItem> {
  const client = await ec(t);
  try {
    if (kind === "replication-group") {
      const res = await client.send(new DescribeReplicationGroupsCommand({ ReplicationGroupId: id }));
      const rg = res.ReplicationGroups?.[0];
      if (!rg) throw new HttpError(404, "ReplicationGroupNotFoundFault", `Replication group '${id}' not found.`);
      const tags = await readTags(client, rg.ARN ?? "");
      return toReplicationGroupItem(rg, tags);
    }
    if (kind === "serverless") {
      const res = await client.send(new DescribeServerlessCachesCommand({ ServerlessCacheName: id }));
      const sc = res.ServerlessCaches?.[0];
      if (!sc) throw new HttpError(404, "ServerlessCacheNotFoundFault", `Serverless cache '${id}' not found.`);
      const tags = await readTags(client, sc.ARN ?? "");
      return toServerlessItem(sc, tags);
    }
    const res = await client.send(new DescribeCacheClustersCommand({ CacheClusterId: id, ShowCacheNodeInfo: true }));
    const cc = res.CacheClusters?.[0];
    if (!cc) throw new HttpError(404, "CacheClusterNotFoundFault", `Cache cluster '${id}' not found.`);
    const tags = await readTags(client, cc.ARN ?? "");
    return toClusterItem(cc, tags);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const name = (err as { name?: string }).name ?? "";
    if (name.includes("NotFound")) {
      throw new HttpError(404, name, `Cache '${id}' not found.`);
    }
    throw err;
  }
}

export interface CreateCacheInput {
  id: string;
  engine: ElastiCacheEngine;
  mode: "serverless" | "cluster";
  description?: string;
  engineVersion?: string;
  nodeType?: string;
  numNodes?: number;
  subnetGroupName?: string;
  subnetIds?: string[];
  securityGroupIds?: string[];
  parameterGroupName?: string;
  snapshotRetentionLimit?: number;
  tags: TagPair[];
}

export async function createCache(t: Target, input: CreateCacheInput): Promise<{ kind: CacheKind; id: string }> {
  const client = await ec(t);
  const sdkTags = input.tags.length ? input.tags.map((x) => ({ Key: x.key, Value: x.value })) : undefined;

  if (input.mode === "serverless") {
    const res = await client.send(
      new CreateServerlessCacheCommand({
        ServerlessCacheName: input.id.trim(),
        Engine: input.engine,
        ...(input.description?.trim() ? { Description: input.description.trim() } : {}),
        ...(input.subnetIds?.length ? { SubnetIds: input.subnetIds } : {}),
        ...(input.securityGroupIds?.length ? { SecurityGroupIds: input.securityGroupIds } : {}),
        ...(input.snapshotRetentionLimit !== undefined
          ? { SnapshotRetentionLimit: input.snapshotRetentionLimit }
          : {}),
        ...(sdkTags ? { Tags: sdkTags } : {}),
      }),
    );
    return { kind: "serverless", id: res.ServerlessCache?.ServerlessCacheName ?? input.id.trim() };
  }

  if (input.engine === "memcached") {
    const res = await client.send(
      new CreateCacheClusterCommand({
        CacheClusterId: input.id.trim(),
        Engine: "memcached",
        ...(input.engineVersion ? { EngineVersion: input.engineVersion } : {}),
        CacheNodeType: input.nodeType || "cache.t3.micro",
        NumCacheNodes: input.numNodes ?? 1,
        ...(input.subnetGroupName ? { CacheSubnetGroupName: input.subnetGroupName } : {}),
        ...(input.securityGroupIds?.length ? { SecurityGroupIds: input.securityGroupIds } : {}),
        ...(input.parameterGroupName ? { CacheParameterGroupName: input.parameterGroupName } : {}),
        ...(sdkTags ? { Tags: sdkTags } : {}),
      }),
    );
    return { kind: "cache-cluster", id: res.CacheCluster?.CacheClusterId ?? input.id.trim() };
  }

  const numClusters = input.numNodes ?? 2;
  const res = await client.send(
    new CreateReplicationGroupCommand({
      ReplicationGroupId: input.id.trim(),
      ReplicationGroupDescription: input.description?.trim() || `${input.engine} cluster ${input.id.trim()}`,
      Engine: input.engine,
      ...(input.engineVersion ? { EngineVersion: input.engineVersion } : {}),
      CacheNodeType: input.nodeType || "cache.t3.micro",
      NumCacheClusters: numClusters,
      AutomaticFailoverEnabled: numClusters >= 2,
      ...(input.subnetGroupName ? { CacheSubnetGroupName: input.subnetGroupName } : {}),
      ...(input.securityGroupIds?.length ? { SecurityGroupIds: input.securityGroupIds } : {}),
      ...(input.parameterGroupName ? { CacheParameterGroupName: input.parameterGroupName } : {}),
      ...(input.snapshotRetentionLimit !== undefined ? { SnapshotRetentionLimit: input.snapshotRetentionLimit } : {}),
      ...(sdkTags ? { Tags: sdkTags } : {}),
    }),
  );
  return { kind: "replication-group", id: res.ReplicationGroup?.ReplicationGroupId ?? input.id.trim() };
}

export async function updateCache(
  t: Target,
  input:
    | { kind: CacheKind; id: string; action: "tags"; tags: TagPair[] }
    | { kind: CacheKind; id: string; action: "modify"; description?: string; snapshotRetentionLimit?: number }
    | { kind: CacheKind; id: string; action: "reboot" },
) {
  const client = await ec(t);
  const current = await getCache(t, input.kind, input.id);

  if (input.action === "tags") {
    if (current.arn) await replaceTags(client, current.arn, input.tags);
    return;
  }

  if (input.action === "reboot") {
    if (input.kind === "serverless") {
      throw new HttpError(400, "ValidationException", "Serverless caches do not require manual node reboots.");
    }
    const targetClusterId = input.kind === "replication-group" ? current.memberClusters[0] : input.id;
    if (!targetClusterId) throw new HttpError(400, "ValidationException", "No member cluster found to reboot.");
    await client.send(
      new RebootCacheClusterCommand({
        CacheClusterId: targetClusterId,
        CacheNodeIdsToReboot: ["0001"],
      }),
    );
    return;
  }

  if (input.kind === "replication-group") {
    await client.send(
      new ModifyReplicationGroupCommand({
        ReplicationGroupId: input.id,
        ...(input.description !== undefined ? { ReplicationGroupDescription: input.description } : {}),
        ...(input.snapshotRetentionLimit !== undefined
          ? { SnapshotRetentionLimit: input.snapshotRetentionLimit }
          : {}),
        ApplyImmediately: true,
      }),
    );
  } else if (input.kind === "serverless") {
    await client.send(
      new ModifyServerlessCacheCommand({
        ServerlessCacheName: input.id,
        ...(input.description !== undefined ? { Description: input.description } : {}),
        ...(input.snapshotRetentionLimit !== undefined
          ? { SnapshotRetentionLimit: input.snapshotRetentionLimit }
          : {}),
      }),
    );
  } else {
    await client.send(
      new ModifyCacheClusterCommand({
        CacheClusterId: input.id,
        ...(input.snapshotRetentionLimit !== undefined
          ? { SnapshotRetentionLimit: input.snapshotRetentionLimit }
          : {}),
        ApplyImmediately: true,
      }),
    );
  }
}

export async function deleteCache(t: Target, input: { kind: CacheKind; id: string; finalSnapshotName?: string }) {
  const client = await ec(t);
  if (input.kind === "replication-group") {
    await client.send(
      new DeleteReplicationGroupCommand({
        ReplicationGroupId: input.id,
        ...(input.finalSnapshotName?.trim() ? { FinalSnapshotIdentifier: input.finalSnapshotName.trim() } : {}),
      }),
    );
  } else if (input.kind === "serverless") {
    await client.send(
      new DeleteServerlessCacheCommand({
        ServerlessCacheName: input.id,
        ...(input.finalSnapshotName?.trim() ? { FinalSnapshotName: input.finalSnapshotName.trim() } : {}),
      }),
    );
  } else {
    await client.send(
      new DeleteCacheClusterCommand({
        CacheClusterId: input.id,
        ...(input.finalSnapshotName?.trim() ? { FinalSnapshotIdentifier: input.finalSnapshotName.trim() } : {}),
      }),
    );
  }
}

// ---------- Live Loopback RESP2 Command Runner ----------

function sendRespOverLoopback(port: number, args: string[], useTls: boolean): Promise<RespValue> {
  return new Promise((resolve, reject) => {
    const socket = useTls
      ? tls.connect({ host: "127.0.0.1", port, rejectUnauthorized: false })
      : net.createConnection({ host: "127.0.0.1", port });
    socket.setTimeout(5000);
    let buffer = Buffer.alloc(0);
    let settled = false;

    const finish = (err: Error | null, val?: RespValue) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve(val!);
    };

    const connectEvent = useTls ? "secureConnect" : "connect";
    socket.on(connectEvent, () => {
      socket.write(encodeRespCommand(args));
    });
    socket.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      const parsed = parseRespFrame(buffer, 0);
      if (parsed) finish(null, parsed.value);
    });
    socket.on("timeout", () => finish(new HttpError(504, "CacheTimeout", "Timed out waiting for cache response.")));
    socket.on("error", (err) => finish(new HttpError(502, "CacheConnectionError", err.message)));
    socket.on("close", () => {
      if (!settled) finish(new HttpError(502, "CacheClosed", "Cache closed the connection before sending a response."));
    });
  });
}

export async function executeCacheCommand(
  t: Target,
  input: { kind: CacheKind; id: string; command: string; target?: "primary" | "reader" },
): Promise<CommandExecutionResult> {
  const args = tokenizeRedisCommand(input.command.trim());
  if (!args.length) throw new HttpError(400, "ValidationException", "Enter a Valkey / Redis command (for example, PING).");

  const cache = await getCache(t, input.kind, input.id);
  if (cache.engine.toLowerCase() === "memcached") {
    throw new HttpError(
      400,
      "ValidationException",
      "Interactive RESP commands are supported on Valkey and Redis OSS caches (not Memcached).",
    );
  }

  const target: "primary" | "reader" = input.target === "reader" ? "reader" : "primary";
  const ep = target === "reader" ? cache.readerEndpoint ?? cache.primaryEndpoint : cache.primaryEndpoint;
  if (!ep || ep.address !== "127.0.0.1" || ep.port < 1 || ep.port > 65535) {
    throw new HttpError(
      400,
      "ValidationException",
      `Cache '${cache.id}' does not have an active local 127.0.0.1 endpoint yet (status: ${cache.status}).`,
    );
  }

  const started = performance.now();
  const result = await sendRespOverLoopback(ep.port, args, Boolean(cache.transitEncryption));
  const durationMs = Math.round(performance.now() - started);

  return {
    command: input.command.trim(),
    args,
    target,
    endpoint: `${ep.address}:${ep.port}`,
    durationMs,
    result,
    formatted: formatRespValue(result),
    isError: result.kind === "error",
  };
}

// ---------- Snapshots, Subnet Groups, Parameter Groups, Engines & Events ----------

export async function listSnapshots(t: Target): Promise<CacheSnapshotItem[]> {
  const client = await ec(t);
  const [stdRes, svlRes] = await Promise.all([
    client.send(new DescribeSnapshotsCommand({})).catch(() => null),
    client.send(new DescribeServerlessCacheSnapshotsCommand({})).catch(() => null),
  ]);

  const std: CacheSnapshotItem[] = (stdRes?.Snapshots ?? []).map((s) => ({
    name: s.SnapshotName ?? "",
    status: s.SnapshotStatus ?? "available",
    sourceId: s.ReplicationGroupId || s.CacheClusterId || "",
    engine: s.Engine ?? "",
    engineVersion: s.EngineVersion ?? "",
    nodeType: s.CacheNodeType,
    createdAt: iso(s.NodeSnapshots?.[0]?.SnapshotCreateTime),
    arn: s.ARN,
    isServerless: false,
  }));
  const svl: CacheSnapshotItem[] = (svlRes?.ServerlessCacheSnapshots ?? []).map((s) => ({
    name: s.ServerlessCacheSnapshotName ?? "",
    status: s.Status ?? "available",
    sourceId: s.ServerlessCacheConfiguration?.ServerlessCacheName ?? "",
    engine: s.ServerlessCacheConfiguration?.Engine ?? "valkey",
    engineVersion: s.ServerlessCacheConfiguration?.MajorEngineVersion ?? "",
    createdAt: iso(s.CreateTime),
    arn: s.ARN,
    isServerless: true,
  }));
  return [...std, ...svl].sort((a, b) => a.name.localeCompare(b.name));
}

export async function createSnapshot(
  t: Target,
  input: { name: string; sourceId: string; kind: CacheKind },
): Promise<{ name: string }> {
  const client = await ec(t);
  if (input.kind === "serverless") {
    const res = await client.send(
      new CreateServerlessCacheSnapshotCommand({
        ServerlessCacheName: input.sourceId,
        ServerlessCacheSnapshotName: input.name.trim(),
      }),
    );
    return { name: res.ServerlessCacheSnapshot?.ServerlessCacheSnapshotName ?? input.name.trim() };
  }
  const res = await client.send(
    new CreateSnapshotCommand({
      SnapshotName: input.name.trim(),
      ...(input.kind === "replication-group"
        ? { ReplicationGroupId: input.sourceId }
        : { CacheClusterId: input.sourceId }),
    }),
  );
  return { name: res.Snapshot?.SnapshotName ?? input.name.trim() };
}

export async function deleteSnapshot(t: Target, input: { name: string; isServerless: boolean }) {
  const client = await ec(t);
  if (input.isServerless) {
    await client.send(new DeleteServerlessCacheSnapshotCommand({ ServerlessCacheSnapshotName: input.name }));
  } else {
    await client.send(new DeleteSnapshotCommand({ SnapshotName: input.name }));
  }
}

export async function listSubnetGroups(t: Target): Promise<CacheSubnetGroupItem[]> {
  const res = await (await ec(t)).send(new DescribeCacheSubnetGroupsCommand({})).catch(() => null);
  return (res?.CacheSubnetGroups ?? [])
    .map((g) => ({
      name: g.CacheSubnetGroupName ?? "",
      description: g.CacheSubnetGroupDescription ?? "",
      vpcId: g.VpcId ?? "",
      subnetIds: (g.Subnets ?? []).map((s) => s.SubnetIdentifier ?? "").filter(Boolean),
      arn: g.ARN,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createSubnetGroup(
  t: Target,
  input: { name: string; description: string; subnetIds: string[] },
) {
  await (await ec(t)).send(
    new CreateCacheSubnetGroupCommand({
      CacheSubnetGroupName: input.name.trim(),
      CacheSubnetGroupDescription: input.description.trim(),
      SubnetIds: input.subnetIds,
    }),
  );
}

export async function deleteSubnetGroup(t: Target, name: string) {
  await (await ec(t)).send(new DeleteCacheSubnetGroupCommand({ CacheSubnetGroupName: name }));
}

export async function listParameterGroups(t: Target): Promise<CacheParameterGroupItem[]> {
  const res = await (await ec(t)).send(new DescribeCacheParameterGroupsCommand({})).catch(() => null);
  return (res?.CacheParameterGroups ?? [])
    .map((g) => ({
      name: g.CacheParameterGroupName ?? "",
      family: g.CacheParameterGroupFamily ?? "",
      description: g.Description ?? "",
      isGlobal: g.IsGlobal,
      arn: g.ARN,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createParameterGroup(
  t: Target,
  input: { name: string; family: string; description: string },
) {
  await (await ec(t)).send(
    new CreateCacheParameterGroupCommand({
      CacheParameterGroupName: input.name.trim(),
      CacheParameterGroupFamily: input.family.trim(),
      Description: input.description.trim(),
    }),
  );
}

export async function deleteParameterGroup(t: Target, name: string) {
  await (await ec(t)).send(new DeleteCacheParameterGroupCommand({ CacheParameterGroupName: name }));
}

export async function listEngineVersions(t: Target) {
  const res = await (await ec(t)).send(new DescribeCacheEngineVersionsCommand({ DefaultOnly: true })).catch(() => null);
  return (res?.CacheEngineVersions ?? []).map((v) => ({
    engine: v.Engine ?? "",
    version: v.EngineVersion ?? "",
    family: v.CacheParameterGroupFamily ?? "",
  }));
}

export async function listEvents(t: Target): Promise<ElasticacheEventItem[]> {
  // aws-emulator enforces MaxRecords between 20 and 100.
  const res = await (await ec(t)).send(new DescribeEventsCommand({ MaxRecords: 50 })).catch(() => null);
  return (res?.Events ?? []).map((e) => ({
    date: iso(e.Date),
    sourceId: e.SourceIdentifier ?? "",
    sourceType: e.SourceType ?? "",
    message: e.Message ?? "",
  }));
}
