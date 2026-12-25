import { describe, expect, it } from "vitest";
import {
  basicPolicy,
  defaultQueueForm,
  durationLabel,
  fromSeconds,
  parseBasicPolicy,
  queueAttributes,
  queueFormError,
  queueFormFrom,
  queueNameError,
  sendError,
  toSeconds,
  type QueueForm,
} from "@/lib/sqs";

const ARN = "arn:aws:sqs:us-east-1:000000000000:orders";
const form = (changes: Partial<QueueForm> = {}): QueueForm => ({ ...defaultQueueForm(), name: "orders", ...changes });

describe("queue names", () => {
  it("follows the SQS rules", () => {
    expect(queueNameError("orders", "standard")).toBeNull();
    expect(queueNameError("orders.fifo", "fifo")).toBeNull();
    expect(queueNameError("orders", "fifo")).toMatch(/\.fifo/);
    expect(queueNameError("my queue", "standard")).toMatch(/letters, numbers/);
    expect(queueNameError("a".repeat(81), "standard")).toMatch(/80/);
  });
});

describe("durations", () => {
  it("converts units both ways", () => {
    expect(toSeconds({ value: "4", unit: "days" })).toBe(345600);
    expect(fromSeconds(345600, ["minutes", "hours", "days"])).toEqual({ value: "4", unit: "days" });
    expect(fromSeconds(90, ["seconds", "minutes", "hours"])).toEqual({ value: "90", unit: "seconds" });
    expect(durationLabel(60)).toBe("1 minute");
    expect(durationLabel(30)).toBe("30 seconds");
    expect(durationLabel(0)).toBe("0 seconds");
    expect(fromSeconds(0, ["seconds", "minutes", "hours"])).toEqual({ value: "0", unit: "seconds" });
  });
});

describe("the queue form", () => {
  it("accepts the console defaults", () => {
    expect(queueFormError(form(), true)).toBeNull();
  });
  it("checks ranges and choices", () => {
    expect(queueFormError(form({ visibility: { value: "13", unit: "hours" } }), true)).toMatch(/Visibility timeout/);
    expect(queueFormError(form({ retention: { value: "30", unit: "seconds" } }), true)).toMatch(/retention/);
    expect(queueFormError(form({ waitTime: "21" }), true)).toMatch(/wait time/);
    expect(queueFormError(form({ maxSize: "2048" }), true)).toMatch(/1024 KiB/);
    expect(queueFormError(form({ dlq: { enabled: true, arn: "arn:aws:sqs:us-east-1:000000000000:dlq.fifo", maxReceives: "3" } }), true)).toMatch(/same type/);
    expect(queueFormError(form({ dlq: { enabled: true, arn: "arn:aws:sqs:us-east-1:000000000000:dlq", maxReceives: "0" } }), true)).toMatch(/Maximum receives/);
    expect(queueFormError(form({ send: { who: "specified", principals: "nobody" } }), true)).toMatch(/isn't an AWS account ID/);
    expect(queueFormError(form({ policyMode: "advanced", policyJson: "{" }), true)).toMatch(/valid JSON/);
  });
  it("builds create attributes", () => {
    const a = queueAttributes(form({ dlq: { enabled: true, arn: "arn:aws:sqs:us-east-1:000000000000:dlq", maxReceives: "3" } }), ARN, true);
    expect(a).toMatchObject({ VisibilityTimeout: "30", MessageRetentionPeriod: "345600", DelaySeconds: "0", MaximumMessageSize: "1048576", ReceiveMessageWaitTimeSeconds: "0", SqsManagedSseEnabled: "true" });
    expect(JSON.parse(a.RedrivePolicy)).toEqual({ deadLetterTargetArn: "arn:aws:sqs:us-east-1:000000000000:dlq", maxReceiveCount: 3 });
    expect(a.FifoQueue).toBeUndefined();
    expect("RedriveAllowPolicy" in a).toBe(false);
  });
  it("clears turned-off settings on edit", () => {
    const a = queueAttributes(form(), ARN, false);
    expect(a.RedrivePolicy).toBe("");
    expect(a.RedriveAllowPolicy).toBe("");
    expect(a.KmsMasterKeyId).toBe("");
  });
  it("sets FIFO and high throughput attributes", () => {
    const a = queueAttributes(form({ type: "fifo", name: "orders.fifo", contentBasedDeduplication: true, highThroughput: true }), ARN, true);
    expect(a).toMatchObject({ FifoQueue: "true", ContentBasedDeduplication: "true", DeduplicationScope: "messageGroup", FifoThroughputLimit: "perMessageGroupId" });
  });
  it("round-trips through the attributes", () => {
    const f = form({
      visibility: { value: "2", unit: "minutes" },
      sse: "kms",
      kmsKey: "alias/aws/sqs",
      dataKeyReuse: { value: "1", unit: "hours" },
      send: { who: "specified", principals: "111122223333" },
      redriveAllow: { enabled: true, permission: "byQueue", queues: ["arn:aws:sqs:us-east-1:000000000000:src"] },
      tags: [{ key: "env", value: "dev" }],
    });
    const attributes = { ...queueAttributes(f, ARN, true), QueueArn: ARN };
    const back = queueFormFrom("orders", attributes, f.tags);
    expect(back.visibility).toEqual(f.visibility);
    expect(back.sse).toBe("kms");
    expect(back.dataKeyReuse).toEqual(f.dataKeyReuse);
    expect(back.send).toEqual(f.send);
    expect(back.policyMode).toBe("basic");
    expect(back.redriveAllow).toEqual(f.redriveAllow);
  });
});

describe("the Basic access policy", () => {
  it("lets the owner do everything, and the chosen principals send or receive", () => {
    const p = JSON.parse(basicPolicy(form({ receive: { who: "specified", principals: "111122223333, arn:aws:iam::111122223333:role/r" } }), ARN));
    expect(p.Statement.map((s: { Sid: string }) => s.Sid)).toEqual(["__owner_statement", "__receiver_statement"]);
    expect(p.Statement[1].Principal.AWS).toEqual(["111122223333", "arn:aws:iam::111122223333:role/r"]);
    expect(p.Statement[1].Action).toContain("SQS:ReceiveMessage");
  });
  it("treats other policies as Advanced", () => {
    expect(parseBasicPolicy(JSON.stringify({ Statement: [{ Sid: "custom" }] }))).toBeNull();
  });
});

describe("messages", () => {
  const standard = { type: "standard" as const, contentBasedDeduplication: false, maxSizeBytes: 1024 };
  const fifo = { type: "fifo" as const, contentBasedDeduplication: false, maxSizeBytes: 1048576 };
  it("checks the body, delay and FIFO IDs", () => {
    expect(sendError({ body: "hi", attributes: [] }, standard)).toBeNull();
    expect(sendError({ body: "", attributes: [] }, standard)).toMatch(/body/);
    expect(sendError({ body: "x".repeat(1025), attributes: [] }, standard)).toMatch(/1 KiB/);
    expect(sendError({ body: "hi", delaySeconds: 901, attributes: [] }, standard)).toMatch(/15 minutes/);
    expect(sendError({ body: "hi", attributes: [] }, fifo)).toMatch(/group ID/);
    expect(sendError({ body: "hi", groupId: "g", attributes: [] }, fifo)).toMatch(/deduplication ID/);
    expect(sendError({ body: "hi", groupId: "g", attributes: [] }, { ...fifo, contentBasedDeduplication: true })).toBeNull();
  });
  it("checks message attributes", () => {
    expect(sendError({ body: "hi", attributes: [{ name: "n", type: "Number", value: "x" }] }, standard)).toMatch(/number/);
    expect(sendError({ body: "hi", attributes: [{ name: "AWS.x", type: "String", value: "v" }] }, standard)).toMatch(/AWS\./);
    expect(sendError({ body: "hi", attributes: [{ name: "b", type: "Binary", value: "aGk=" }] }, standard)).toBeNull();
  });
});
