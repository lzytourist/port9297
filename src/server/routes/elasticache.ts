import "server-only";
import {
  createCacheFormError,
  ELASTICACHE_ENGINES,
  parameterGroupFormError,
  snapshotFormError,
  subnetGroupFormError,
  type CacheKind,
  type ElastiCacheEngine,
  type TagPair,
} from "@/lib/elasticache";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj } from "@/server/routes/sqs";
import { listSecurityGroups, listSubnets, listVpcs } from "@/server/services/ec2";
import {
  createCache,
  createParameterGroup,
  createSnapshot,
  createSubnetGroup,
  deleteCache,
  deleteParameterGroup,
  deleteSnapshot,
  deleteSubnetGroup,
  executeCacheCommand,
  getCache,
  listCaches,
  listEngineVersions,
  listEvents,
  listParameterGroups,
  listSnapshots,
  listSubnetGroups,
  updateCache,
} from "@/server/services/elasticache";

const bad = (message: string) => new HttpError(400, "ValidationException", message);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const strs = (v: unknown) =>
  (Array.isArray(v) ? v : []).filter((s): s is string => typeof s === "string").map((s) => s.trim()).filter(Boolean);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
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

function parseKind(raw: string): CacheKind {
  if (raw === "serverless" || raw === "cache-cluster" || raw === "replication-group") return raw;
  throw bad("Specify a valid cache kind (replication-group, serverless, or cache-cluster).");
}

function parseEngine(raw: string): ElastiCacheEngine {
  const e = raw.toLowerCase();
  if ((ELASTICACHE_ENGINES as readonly string[]).includes(e)) return e as ElastiCacheEngine;
  return "valkey";
}

export const dashboardGET = route(async (request) => {
  const t = targetOf(request);
  const [caches, snapshots, subnetGroups, parameterGroups, events] = await Promise.all([
    listCaches(t).catch(() => []),
    listSnapshots(t).catch(() => []),
    listSubnetGroups(t).catch(() => []),
    listParameterGroups(t).catch(() => []),
    listEvents(t).catch(() => []),
  ]);
  return Response.json({
    counts: {
      totalCaches: caches.length,
      valkeyRedis: caches.filter((c) => c.engine !== "memcached").length,
      serverless: caches.filter((c) => c.kind === "serverless").length,
      memcached: caches.filter((c) => c.engine === "memcached").length,
      snapshots: snapshots.length,
      subnetGroups: subnetGroups.length,
      parameterGroups: parameterGroups.length,
    },
    caches: caches.slice(0, 12),
    events: events.slice(0, 15),
  });
});

export const cachesGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  if (url.searchParams.get("options") === "1") {
    const [vpcs, subnets, securityGroups, subnetGroups, parameterGroups, engineVersions] = await Promise.all([
      listVpcs(t).catch(() => []),
      listSubnets(t).catch(() => []),
      listSecurityGroups(t).catch(() => []),
      listSubnetGroups(t).catch(() => []),
      listParameterGroups(t).catch(() => []),
      listEngineVersions(t).catch(() => []),
    ]);
    return Response.json({ vpcs, subnets, securityGroups, subnetGroups, parameterGroups, engineVersions });
  }
  return Response.json(await listCaches(t));
});

export const cachesPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const id = str(b.id);
  const engine = parseEngine(str(b.engine));
  const mode: "serverless" | "cluster" = b.mode === "serverless" ? "serverless" : "cluster";
  const numNodes = num(b.numNodes);
  check(createCacheFormError({ id, engine, mode, numNodes }));

  const created = await createCache(t, {
    id,
    engine,
    mode,
    description: str(b.description) || undefined,
    engineVersion: str(b.engineVersion) || undefined,
    nodeType: str(b.nodeType) || undefined,
    numNodes,
    subnetGroupName: str(b.subnetGroupName) || undefined,
    subnetIds: strs(b.subnetIds),
    securityGroupIds: strs(b.securityGroupIds),
    parameterGroupName: str(b.parameterGroupName) || undefined,
    snapshotRetentionLimit: num(b.snapshotRetentionLimit),
    tags: tagsOf(b.tags),
  });
  return Response.json(created, { status: 201 });
});

export const cacheGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const kind = parseKind(str(url.searchParams.get("kind")));
  const id = need(str(url.searchParams.get("id")), "a cache ID");
  return Response.json(await getCache(t, kind, id));
});

export const cachePATCH = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const kind = parseKind(str(b.kind));
  const id = need(str(b.id), "a cache ID");
  const action = str(b.action);

  if (action === "execute-command") {
    return Response.json(
      await executeCacheCommand(t, {
        kind,
        id,
        command: need(typeof b.command === "string" ? b.command : "", "a command"),
        target: b.target === "reader" ? "reader" : "primary",
      }),
    );
  }
  if (action === "tags") {
    await updateCache(t, { kind, id, action: "tags", tags: tagsOf(b.tags) });
    return Response.json({ ok: true });
  }
  if (action === "reboot") {
    await updateCache(t, { kind, id, action: "reboot" });
    return Response.json({ ok: true });
  }
  if (action === "modify") {
    await updateCache(t, {
      kind,
      id,
      action: "modify",
      description: typeof b.description === "string" ? b.description : undefined,
      snapshotRetentionLimit: num(b.snapshotRetentionLimit),
    });
    return Response.json({ ok: true });
  }
  throw bad("Unknown cache action.");
});

export const cacheDELETE = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const kind = parseKind(str(b.kind));
  const id = need(str(b.id), "a cache ID");
  await deleteCache(t, { kind, id, finalSnapshotName: str(b.finalSnapshotName) || undefined });
  return Response.json({ ok: true });
});

export const snapshotsGET = route(async (request) => Response.json(await listSnapshots(targetOf(request))));

export const snapshotsPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const name = str(b.name);
  const sourceId = str(b.sourceId);
  const kind = parseKind(str(b.kind));
  check(snapshotFormError({ name, sourceId }));
  return Response.json(await createSnapshot(t, { name, sourceId, kind }), { status: 201 });
});

export const snapshotsDELETE = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  await deleteSnapshot(t, { name: need(str(b.name), "a snapshot name"), isServerless: b.isServerless === true });
  return Response.json({ ok: true });
});

export const subnetGroupsGET = route(async (request) => Response.json(await listSubnetGroups(targetOf(request))));

export const subnetGroupsPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const name = str(b.name);
  const description = str(b.description);
  const subnetIds = strs(b.subnetIds);
  check(subnetGroupFormError({ name, description, subnetIds }));
  await createSubnetGroup(t, { name, description, subnetIds });
  return Response.json({ ok: true }, { status: 201 });
});

export const subnetGroupsDELETE = route(async (request) => {
  const b = obj(await readJson<unknown>(request));
  await deleteSubnetGroup(targetOf(request), need(str(b.name), "a subnet group name"));
  return Response.json({ ok: true });
});

export const parameterGroupsGET = route(async (request) => Response.json(await listParameterGroups(targetOf(request))));

export const parameterGroupsPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const name = str(b.name);
  const family = str(b.family);
  const description = str(b.description);
  check(parameterGroupFormError({ name, family, description }));
  await createParameterGroup(t, { name, family, description });
  return Response.json({ ok: true }, { status: 201 });
});

export const parameterGroupsDELETE = route(async (request) => {
  const b = obj(await readJson<unknown>(request));
  await deleteParameterGroup(targetOf(request), need(str(b.name), "a parameter group name"));
  return Response.json({ ok: true });
});
