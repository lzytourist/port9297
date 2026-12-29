import { rmdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { instanceDir } from "@/server/emulator/config";
import { startEmulator, stopEmulator } from "@/server/emulator/manager";
import { clearCalls, listCalls } from "@/server/recorder/recorder";
import * as ec2 from "@/server/services/ec2";
import * as ecache from "@/server/services/elasticache";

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

describe("ElastiCache (Valkey, Serverless, Memcached & live RESP2 data plane) against aws-emulator", () => {
  it("runs live RESP commands across Primary & Reader Replica, manages Serverless, Snapshots, Subnet/Parameter groups, and cleans up", async () => {
    const t = { port, region: "us-east-1" };
    clearCalls(port);

    // 1. Subnet group & custom parameter group
    const subnets = await ec2.listSubnets(t);
    const twoSubnets = subnets.slice(0, 2).map((s) => s.id);
    await ecache.createSubnetGroup(t, {
      name: "it-cache-subnets",
      description: "Integration cache subnets",
      subnetIds: twoSubnets,
    });
    await ecache.createParameterGroup(t, {
      name: "it-valkey-params",
      family: "valkey8",
      description: "Integration parameter group",
    });
    expect((await ecache.listSubnetGroups(t)).some((g) => g.name === "it-cache-subnets")).toBe(true);
    expect((await ecache.listParameterGroups(t)).some((g) => g.name === "it-valkey-params")).toBe(true);

    // 2. Valkey Replication Group (Primary + Reader Replica)
    const createdRg = await ecache.createCache(t, {
      id: "it-valkey-rg",
      engine: "valkey",
      mode: "cluster",
      description: "Integration Valkey cluster",
      nodeType: "cache.t3.micro",
      numNodes: 2,
      tags: [{ key: "Env", value: "Test" }],
    });
    expect(createdRg).toEqual({ kind: "replication-group", id: "it-valkey-rg" });

    const readyRg = await waitFor(
      () => ecache.getCache(t, "replication-group", "it-valkey-rg"),
      (c) => c.status === "available" && Boolean(c.primaryEndpoint) && Boolean(c.readerEndpoint),
    );
    expect(readyRg.status).toBe("available");
    expect(readyRg.primaryEndpoint?.address).toBe("127.0.0.1");
    expect(readyRg.readerEndpoint?.address).toBe("127.0.0.1");
    expect(readyRg.tags).toContainEqual({ key: "Env", value: "Test" });

    // 3. Live RESP2 commands on Primary & Reader Replica
    const ping = await ecache.executeCacheCommand(t, {
      kind: "replication-group",
      id: "it-valkey-rg",
      command: "PING",
      target: "primary",
    });
    expect(ping.isError).toBe(false);
    expect(ping.formatted).toBe("PONG");

    const setRes = await ecache.executeCacheCommand(t, {
      kind: "replication-group",
      id: "it-valkey-rg",
      command: 'SET greeting "Hello ElastiCache"',
      target: "primary",
    });
    expect(setRes.formatted).toBe("OK");

    const getReader = await ecache.executeCacheCommand(t, {
      kind: "replication-group",
      id: "it-valkey-rg",
      command: "GET greeting",
      target: "reader",
    });
    expect(getReader.result).toEqual({ kind: "string", text: "Hello ElastiCache" });

    const incr = await ecache.executeCacheCommand(t, {
      kind: "replication-group",
      id: "it-valkey-rg",
      command: "INCR hits",
      target: "primary",
    });
    expect(incr.result).toEqual({ kind: "integer", value: 1 });

    const dbsize = await ecache.executeCacheCommand(t, {
      kind: "replication-group",
      id: "it-valkey-rg",
      command: "DBSIZE",
      target: "primary",
    });
    expect(dbsize.result).toEqual({ kind: "integer", value: 2 });

    const info = await ecache.executeCacheCommand(t, {
      kind: "replication-group",
      id: "it-valkey-rg",
      command: "INFO",
      target: "primary",
    });
    expect(info.formatted).toContain("redis_version:");

    // 4. Valkey Serverless Cache + live PING
    const createdSvl = await ecache.createCache(t, {
      id: "it-valkey-svl",
      engine: "valkey",
      mode: "serverless",
      description: "Integration serverless",
      tags: [],
    });
    expect(createdSvl.kind).toBe("serverless");

    const readySvl = await waitFor(
      () => ecache.getCache(t, "serverless", "it-valkey-svl"),
      (c) => c.status === "available" && Boolean(c.primaryEndpoint),
    );
    const svlPing = await ecache.executeCacheCommand(t, {
      kind: "serverless",
      id: "it-valkey-svl",
      command: "PING",
      target: "primary",
    });
    expect(readySvl.primaryEndpoint?.address).toBe("127.0.0.1");
    expect(svlPing.formatted).toBe("PONG");

    // 5. Snapshot, Memcached cluster, listCaches (verifying member clusters aren't duplicated) & events
    await ecache.createSnapshot(t, { name: "it-snap-1", sourceId: "it-valkey-rg", kind: "replication-group" });
    expect((await ecache.listSnapshots(t)).some((s) => s.name === "it-snap-1")).toBe(true);

    await ecache.createCache(t, {
      id: "it-memcached",
      engine: "memcached",
      mode: "cluster",
      nodeType: "cache.t3.micro",
      numNodes: 1,
      tags: [],
    });

    const allCaches = await ecache.listCaches(t);
    expect(allCaches.map((c) => c.id)).toEqual(
      expect.arrayContaining(["it-valkey-rg", "it-valkey-svl", "it-memcached"]),
    );
    expect(allCaches.some((c) => c.id === "it-valkey-rg-001")).toBe(false);

    const events = await ecache.listEvents(t);
    expect(Array.isArray(events)).toBe(true);

    // 6. Wait for snapshotting to finish, then clean teardown & snippet check
    await waitFor(
      () => ecache.getCache(t, "replication-group", "it-valkey-rg"),
      (c) => c.status === "available",
    );
    await ecache.deleteCache(t, { kind: "replication-group", id: "it-valkey-rg" });
    await ecache.deleteCache(t, { kind: "serverless", id: "it-valkey-svl" });
    await ecache.deleteCache(t, { kind: "cache-cluster", id: "it-memcached" });
    await ecache.deleteSnapshot(t, { name: "it-snap-1", isServerless: false }).catch(() => undefined);
    await ecache.deleteParameterGroup(t, "it-valkey-params");
    await ecache.deleteSubnetGroup(t, "it-cache-subnets");

    const calls = listCalls({ port });
    const createCall = calls.find((c) => c.service === "elasticache" && c.operation === "CreateReplicationGroup");
    expect(createCall?.snippets.cli).toContain("aws elasticache create-replication-group");
  }, 60_000);
});
