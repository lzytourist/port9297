import { describe, expect, it } from "vitest";
import {
  bucketNameFromArn,
  consumerNameError,
  DEMO_TEMPLATES,
  firehoseBufferError,
  firehoseNameError,
  firehoseNameFromArn,
  kinesisStatusIndicator,
  partitionKeyError,
  pollKinesis,
  resourcePolicyJsonError,
  retentionHoursError,
  shardCountError,
  streamNameError,
  streamNameFromArn,
} from "@/lib/kinesis";

describe("Kinesis & Firehose validators", () => {
  it("validates data stream names, shards, retention, consumers, and partition keys", () => {
    expect(streamNameError("orders-stream_v1.0")).toBeNull();
    expect(streamNameError("")).toMatch(/Enter/);
    expect(streamNameError("a".repeat(129))).toMatch(/128/);
    expect(streamNameError("bad stream!")).toMatch(/only letters/);

    expect(shardCountError("ON_DEMAND", 0)).toBeNull();
    expect(shardCountError("PROVISIONED", 4)).toBeNull();
    expect(shardCountError("PROVISIONED", 0)).toMatch(/1 and 500/);
    expect(shardCountError("PROVISIONED", 501)).toMatch(/1 and 500/);
    expect(shardCountError("PROVISIONED", 1.5)).toMatch(/whole number/);

    expect(retentionHoursError(24)).toBeNull();
    expect(retentionHoursError(168)).toBeNull();
    expect(retentionHoursError(8760)).toBeNull();
    expect(retentionHoursError(23)).toMatch(/24/);
    expect(retentionHoursError(8761)).toMatch(/8,760/);

    expect(consumerNameError("analytics-efo_1")).toBeNull();
    expect(consumerNameError("")).toMatch(/Enter/);
    expect(consumerNameError("bad consumer")).toMatch(/only letters/);

    expect(partitionKeyError("order-123")).toBeNull();
    expect(partitionKeyError("")).toMatch(/Enter/);
    expect(partitionKeyError("x".repeat(257))).toMatch(/256/);
  });

  it("validates resource policy JSON and Firehose parameters", () => {
    expect(resourcePolicyJsonError("")).toBeNull();
    expect(resourcePolicyJsonError('{"Version":"2012-10-17","Statement":[]}')).toBeNull();
    expect(resourcePolicyJsonError("{}")).toMatch(/Statement/);
    expect(resourcePolicyJsonError("not json")).toMatch(/valid JSON/);

    expect(firehoseNameError("PUT-S3-events_1")).toBeNull();
    expect(firehoseNameError("")).toMatch(/Enter/);
    expect(firehoseNameError("a".repeat(65))).toMatch(/64/);
    expect(firehoseNameError("bad/name")).toMatch(/only letters/);

    expect(firehoseBufferError(1, 5)).toBeNull();
    expect(firehoseBufferError(128, 900)).toBeNull();
    expect(firehoseBufferError(0, 60)).toMatch(/1 and 128/);
    expect(firehoseBufferError(5, 0)).toMatch(/1 and 900/);
    expect(firehoseBufferError(5, 901)).toMatch(/1 and 900/);
  });
});

describe("Kinesis & Firehose ARN helpers, indicators, and demo templates", () => {
  it("extracts resource names from ARNs", () => {
    expect(bucketNameFromArn("arn:aws:s3:::fh-dest-bucket")).toBe("fh-dest-bucket");
    expect(bucketNameFromArn("fh-dest-bucket")).toBe("fh-dest-bucket");
    expect(streamNameFromArn("arn:aws:kinesis:us-east-1:000000000000:stream/orders-stream")).toBe("orders-stream");
    expect(streamNameFromArn("arn:aws:kinesis:us-east-1:000000000000:stream/orders-stream/consumer/c1:123")).toBe(
      "orders-stream",
    );
    expect(firehoseNameFromArn("arn:aws:firehose:us-east-1:000000000000:deliverystream/logs-to-s3")).toBe("logs-to-s3");
  });

  it("maps statuses and polling intervals", () => {
    expect(kinesisStatusIndicator("ACTIVE")).toEqual({ type: "success", label: "ACTIVE" });
    expect(kinesisStatusIndicator("CREATING")).toEqual({ type: "in-progress", label: "CREATING" });
    expect(kinesisStatusIndicator("UPDATING")).toEqual({ type: "in-progress", label: "UPDATING" });
    expect(kinesisStatusIndicator("ENABLING")).toEqual({ type: "in-progress", label: "ENABLING" });
    expect(kinesisStatusIndicator("DISABLED")).toEqual({ type: "stopped", label: "DISABLED" });
    expect(kinesisStatusIndicator("FAILED")).toEqual({ type: "error", label: "FAILED" });

    expect(pollKinesis(["ACTIVE", "DISABLED"])).toBe(0);
    expect(pollKinesis(["ACTIVE", "CREATING"])).toBe(2000);
    expect(pollKinesis(["ENABLING"])).toBe(2000);
  });

  it("provides valid deterministic JSON demo templates", () => {
    expect(DEMO_TEMPLATES.length).toBeGreaterThanOrEqual(3);
    for (const tpl of DEMO_TEMPLATES) {
      expect(tpl.records.length).toBe(3);
      for (const rec of tpl.records) {
        expect(rec.partitionKey.length).toBeGreaterThan(0);
        expect(() => JSON.parse(rec.data)).not.toThrow();
      }
    }
  });
});
