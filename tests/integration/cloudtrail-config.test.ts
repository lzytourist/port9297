import { rmdirSync } from "node:fs";
import { CreateBucketCommand, PutBucketVersioningCommand } from "@aws-sdk/client-s3";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getClient } from "@/server/aws/clients";
import { instanceDir } from "@/server/emulator/config";
import { startEmulator, stopEmulator } from "@/server/emulator/manager";
import { clearCalls, listCalls } from "@/server/recorder/recorder";
import * as cfg from "@/server/services/aws-config";
import * as ct from "@/server/services/cloudtrail";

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

describe("CloudTrail & AWS Config against aws-emulator", () => {
  it("delivers .json.gz CloudTrail logs to S3, queries LookupEvents, discovers resources in Config, evaluates S3 versioning rule NON_COMPLIANT -> COMPLIANT, and runs SelectResourceConfig SQL", async () => {
    const t = { port, region: "us-east-1" };
    clearCalls(port);

    // 1. CloudTrail: create trail with auto S3 bucket + policy + start logging
    const trail = await ct.createTrail(t, {
      name: "it-audit-trail",
      s3BucketName: "it-ct-logs-bkt",
      createBucket: true,
      isMultiRegionTrail: true,
      includeGlobalServiceEvents: true,
      enableLogFileValidation: true,
      readWriteType: "All",
      startLogging: true,
      tags: [{ key: "Team", value: "Sec" }],
    });
    expect(trail.name).toBe("it-audit-trail");

    // Generate live management events
    const s3 = await getClient("s3", port, t.region);
    await s3.send(new CreateBucketCommand({ Bucket: "it-monitored-bkt" }));

    // LookupEvents
    const events = await ct.lookupEvents(t, { attributeKey: "EventName", attributeValue: "CreateBucket", maxResults: 20 });
    expect(events.some((e) => e.eventName === "CreateBucket")).toBe(true);
    expect(events[0]?.parsedEvent?.eventName).toBe("CreateBucket");

    // Delivered .json.gz log files in S3
    const trailDetails = await waitFor(
      () => ct.getTrail(t, "it-audit-trail"),
      (d) => d.deliveredLogs.length > 0,
    );
    expect(trailDetails.isLogging).toBe(true);
    expect(trailDetails.tags).toContainEqual({ key: "Team", value: "Sec" });
    expect(trailDetails.deliveredLogs.length).toBeGreaterThan(0);

    const logContent = await ct.readDeliveredTrailLog(t, "it-ct-logs-bkt", trailDetails.deliveredLogs[0].key);
    expect(logContent).toContain("Records");

    // Event Data Store CRUD
    const eds = await ct.createEventDataStore(t, {
      name: "it-lake-eds",
      multiRegionEnabled: true,
      retentionPeriod: 30,
      terminationProtectionEnabled: false,
    });
    expect(eds.arn).toContain(":eventdatastore/");
    expect((await ct.listEventDataStores(t)).some((s) => s.name === "it-lake-eds")).toBe(true);

    // 2. AWS Config: 1-click setup recorder + discovery + live compliance rule + SQL query
    const rec = await cfg.setupConfigRecorder(t, {
      s3BucketName: "it-cfg-bkt",
      createBucket: true,
      allSupported: true,
      includeGlobal: true,
    });
    expect(rec.configured).toBe(true);
    expect(rec.recording).toBe(true);

    const discovered = await waitFor(
      () => cfg.getDiscoveredCounts(t),
      (d) => d.counts.some((c) => c.resourceType === "AWS::S3::Bucket" && c.count >= 2),
    );
    expect(discovered.total).toBeGreaterThanOrEqual(2);

    const s3Detail = await cfg.getResourceConfig(t, "AWS::S3::Bucket", "it-monitored-bkt");
    expect(s3Detail.resourceId).toBe("it-monitored-bkt");
    expect(s3Detail.consoleHref).toBe("/s3/buckets/it-monitored-bkt");

    // Put managed rule S3_BUCKET_VERSIONING_ENABLED -> NON_COMPLIANT
    await cfg.putConfigRule(t, {
      name: "it-s3-versioning",
      description: "Require S3 versioning",
      owner: "AWS",
      sourceIdentifier: "S3_BUCKET_VERSIONING_ENABLED",
      scopeResourceTypes: ["AWS::S3::Bucket"],
    });

    const beforeFix = await waitFor(
      () => cfg.getConfigRule(t, "it-s3-versioning"),
      (r) => r.evaluations.some((e) => e.resourceId === "it-monitored-bkt" && e.complianceType === "NON_COMPLIANT"),
    );
    expect(beforeFix.evaluations.find((e) => e.resourceId === "it-monitored-bkt")?.complianceType).toBe("NON_COMPLIANT");

    // Remediate bucket (enable versioning) & re-evaluate -> COMPLIANT
    await s3.send(
      new PutBucketVersioningCommand({
        Bucket: "it-monitored-bkt",
        VersioningConfiguration: { Status: "Enabled" },
      }),
    );
    await cfg.evaluateConfigRules(t, ["it-s3-versioning"]);

    const afterFix = await waitFor(
      () => cfg.getConfigRule(t, "it-s3-versioning"),
      (r) => r.evaluations.some((e) => e.resourceId === "it-monitored-bkt" && e.complianceType === "COMPLIANT"),
    );
    expect(afterFix.evaluations.find((e) => e.resourceId === "it-monitored-bkt")?.complianceType).toBe("COMPLIANT");

    // Advanced SQL Query (SelectResourceConfig)
    const sqlRes = await cfg.runConfigQuery(
      t,
      "SELECT resourceId, resourceType, resourceName WHERE resourceType = 'AWS::S3::Bucket'",
    );
    expect(sqlRes.rows.some((row) => row.resourceId === "it-monitored-bkt")).toBe(true);

    // 3. Cleanup & recorded snippets check
    await cfg.deleteConfigRule(t, "it-s3-versioning");
    await cfg.toggleConfigRecorder(t, { name: "default", recording: false });
    await ct.deleteEventDataStore(t, eds.arn, true);
    await ct.deleteTrail(t, "it-audit-trail");

    const calls = listCalls({ port });
    const ctCall = calls.find((c) => c.service === "cloudtrail" && c.operation === "CreateTrail");
    const cfgCall = calls.find((c) => c.service === "configservice" && c.operation === "PutConfigRule");
    expect(ctCall?.snippets.cli).toContain("aws cloudtrail create-trail");
    expect(cfgCall?.snippets.cli).toContain("aws configservice put-config-rule");
    expect(cfgCall?.snippets.python).toContain('boto3.client("config")');
  }, 60_000);
});
