import { rmdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { instanceDir } from "@/server/emulator/config";
import { startEmulator, stopEmulator } from "@/server/emulator/manager";
import { clearCalls, listCalls } from "@/server/recorder/recorder";
import * as ec2 from "@/server/services/ec2";
import * as elb from "@/server/services/elb";
import * as r53 from "@/server/services/route53";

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

async function waitFor<T>(fn: () => Promise<T>, ready: (v: T) => boolean, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last = await fn();
  while (!ready(last) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
    last = await fn();
  }
  return last;
}

describe("Route 53 Hosted Zones, DNS Records, Alias Targets, TestDNSAnswer & Health Checks against aws-emulator", () => {
  it("creates public/private zones, ALB alias & weighted/failover records, live TestDNSAnswer, live ALB health check, and clean teardown", async () => {
    const t = { port, region: "us-east-1" };
    clearCalls(port);

    // 1. Create a live ALB with a 200 OK fixed response listener so we can test both Alias target & HTTP Health Check
    const [vpcs, subnets] = await Promise.all([ec2.listVpcs(t), ec2.listSubnets(t)]);
    const vpc = vpcs.find((v) => v.isDefault) ?? vpcs[0];
    const byAz = new Map<string, string>();
    for (const s of subnets.filter((x) => x.vpcId === vpc.id)) {
      if (!byAz.has(s.az)) byAz.set(s.az, s.id);
    }
    const twoSubnets = [...byAz.values()].slice(0, 2);

    const albCreated = await elb.createLoadBalancer(t, {
      name: "it-r53-alb",
      type: "application",
      scheme: "internet-facing",
      subnetIds: twoSubnets,
      securityGroupIds: [],
      deletionProtection: false,
      listeners: [
        {
          protocol: "HTTP",
          port: 80,
          defaultAction: {
            type: "fixed-response",
            statusCode: "200",
            contentType: "application/json",
            messageBody: '{"ok":true}',
          },
        },
      ],
      tags: [],
    });

    const activeAlb = await waitFor(
      () => elb.getLoadBalancer(t, albCreated.arn),
      (lb) => lb.state.toLowerCase() === "active" && /^127\.0\.0\.1:\d+$/.test(lb.dnsName),
    );
    const [albIp, albPortStr] = activeAlb.dnsName.split(":");
    const albPort = Number(albPortStr);

    const aliasTargets = await r53.listAliasTargets(t);
    const albTarget = aliasTargets.find((a) => a.dnsName === activeAlb.dnsName);
    expect(albTarget).toBeTruthy();

    // 2. Create HTTP Health Check pointing at the live ALB socket & inspect observations
    const hcCreated = await r53.createHealthCheck(t, {
      name: "alb-ping-hc",
      type: "HTTP",
      ipAddress: albIp,
      port: albPort,
      resourcePath: "/ping",
      requestInterval: 10,
      failureThreshold: 1,
      inverted: false,
      tags: [{ key: "Env", value: "Test" }],
    });
    expect(hcCreated.id).toBeTruthy();

    const hcDetails = await r53.getHealthCheck(t, hcCreated.id);
    expect(hcDetails.name).toBe("alb-ping-hc");
    expect(hcDetails.observations.length).toBeGreaterThan(0);
    expect(hcDetails.tags).toContainEqual({ key: "Env", value: "Test" });

    await r53.updateHealthCheck(t, {
      id: hcCreated.id,
      kind: "config",
      resourcePath: "/healthz",
      failureThreshold: 2,
    });
    const hcUpdated = await r53.getHealthCheck(t, hcCreated.id);
    expect(hcUpdated.resourcePath).toBe("/healthz");
    expect(hcUpdated.failureThreshold).toBe(2);

    // 3. Create Public & Private Hosted Zones
    const pubZone = await r53.createHostedZone(t, {
      name: "example.com",
      comment: "Public test zone",
      privateZone: false,
      tags: [{ key: "Team", value: "Net" }],
    });
    expect(pubZone.id).toBeTruthy();

    const privZone = await r53.createHostedZone(t, {
      name: "internal.local",
      comment: "Private VPC zone",
      privateZone: true,
      vpcId: vpc.id,
      vpcRegion: "us-east-1",
      tags: [],
    });
    const privDetails = await r53.getHostedZone(t, privZone.id);
    expect(privDetails.privateZone).toBe(true);
    expect(privDetails.vpcs.some((v) => v.vpcId === vpc.id)).toBe(true);

    // 4. Create Simple A, auto-quoted TXT, Weighted, Failover (with HC), and ALB Alias records
    await r53.saveRecord(t, {
      zoneId: pubZone.id,
      zoneName: "example.com.",
      record: {
        name: "api",
        type: "A",
        routingPolicy: "SIMPLE",
        isAlias: false,
        ttl: 300,
        values: ["10.0.1.10", "10.0.1.11"],
      },
    });
    await r53.saveRecord(t, {
      zoneId: pubZone.id,
      zoneName: "example.com.",
      record: {
        name: "_verify",
        type: "TXT",
        routingPolicy: "SIMPLE",
        isAlias: false,
        ttl: 60,
        values: ["v=spf1 -all"],
      },
    });
    await r53.saveRecord(t, {
      zoneId: pubZone.id,
      zoneName: "example.com.",
      record: {
        name: "canary",
        type: "A",
        routingPolicy: "WEIGHTED",
        isAlias: false,
        ttl: 60,
        values: ["10.0.2.1"],
        setIdentifier: "blue",
        weight: 90,
      },
    });
    await r53.saveRecord(t, {
      zoneId: pubZone.id,
      zoneName: "example.com.",
      record: {
        name: "canary",
        type: "A",
        routingPolicy: "WEIGHTED",
        isAlias: false,
        ttl: 60,
        values: ["10.0.2.2"],
        setIdentifier: "green",
        weight: 10,
      },
    });
    await r53.saveRecord(t, {
      zoneId: pubZone.id,
      zoneName: "example.com.",
      record: {
        name: "ha",
        type: "A",
        routingPolicy: "FAILOVER",
        isAlias: false,
        ttl: 60,
        values: ["10.0.3.1"],
        setIdentifier: "primary",
        failover: "PRIMARY",
        healthCheckId: hcCreated.id,
      },
    });
    await r53.saveRecord(t, {
      zoneId: pubZone.id,
      zoneName: "example.com.",
      record: {
        name: "app",
        type: "A",
        routingPolicy: "SIMPLE",
        isAlias: true,
        values: [],
        aliasTarget: {
          hostedZoneId: albTarget!.hostedZoneId,
          dnsName: albTarget!.dnsName,
          evaluateTargetHealth: false,
        },
      },
    });

    // 5. Rename api.example.com -> v2-api.example.com (atomic DELETE + UPSERT)
    const beforeRename = await r53.getHostedZone(t, pubZone.id);
    const oldApiRec = beforeRename.records.find((r) => r.name === "api.example.com." && r.type === "A")!;
    expect(oldApiRec).toBeTruthy();

    await r53.saveRecord(t, {
      zoneId: pubZone.id,
      zoneName: "example.com.",
      previous: oldApiRec,
      record: {
        name: "v2-api",
        type: "A",
        routingPolicy: "SIMPLE",
        isAlias: false,
        ttl: 120,
        values: ["10.0.1.20"],
      },
    });

    const afterRename = await r53.getHostedZone(t, pubZone.id);
    expect(afterRename.records.some((r) => r.name === "api.example.com.")).toBe(false);
    expect(afterRename.records.some((r) => r.name === "v2-api.example.com.")).toBe(true);
    expect(afterRename.records.find((r) => r.name === "_verify.example.com.")?.values).toEqual(['"v=spf1 -all"']);

    // 6. Live TestDNSAnswer for simple A record and ALB Alias record
    const ansSimple = await r53.testDnsAnswer(t, {
      zoneId: pubZone.id,
      recordName: "v2-api.example.com",
      recordType: "A",
    });
    expect(ansSimple.responseCode).toBe("NOERROR");
    expect(ansSimple.recordData).toEqual(["10.0.1.20"]);

    const ansAlias = await r53.testDnsAnswer(t, {
      zoneId: pubZone.id,
      recordName: "app.example.com",
      recordType: "A",
    });
    expect(ansAlias.responseCode).toBe("NOERROR");
    expect(ansAlias.recordData).toContain("127.0.0.1");

    // 7. Force-delete zones (cleans up all non-default records automatically), delete health check & ALB
    await r53.deleteHostedZone(t, { id: pubZone.id, force: true });
    await r53.deleteHostedZone(t, { id: privZone.id, force: true });
    await r53.deleteHealthCheck(t, hcCreated.id);
    await elb.deleteLoadBalancer(t, albCreated.arn);

    // 8. Verify recorded Route 53 calls & generated snippets
    const calls = listCalls({ port });
    const hzCall = calls.find((c) => c.service === "route53" && c.operation === "CreateHostedZone" && c.ok);
    expect(hzCall).toBeTruthy();
    expect(hzCall!.snippets.cli).toContain("aws route53 create-hosted-zone");
    expect(hzCall!.snippets.javascript).toContain("@aws-sdk/client-route-53");
    expect(hzCall!.snippets.python).toContain('boto3.client("route53")');
  }, 60_000);
});
