import { describe, expect, it } from "vitest";
import { aliasNameError, durationLabel, envKeyError, environmentError, parseReport, resourceNameOf } from "@/lib/lambda";

describe("Lambda validation", () => {
  it("needs environment keys of at least 2 characters", () => {
    expect(envKeyError("A")).not.toBeNull();
    expect(envKeyError("AB")).toBeNull();
    expect(envKeyError("1A")).not.toBeNull();
    expect(environmentError([{ key: "AB", value: "1" }, { key: "AB", value: "2" }])).toMatch(/only once/);
    expect(environmentError([{ key: "BIG", value: "x".repeat(5000) }])).toMatch(/4 KB/);
  });

  it("rejects alias names that are only digits", () => {
    expect(aliasNameError("live")).toBeNull();
    expect(aliasNameError("123")).toMatch(/only numbers/);
    expect(aliasNameError("has space")).not.toBeNull();
  });
});

describe("Lambda formatting", () => {
  it("shows timeouts as the console does", () => {
    expect(durationLabel(3)).toBe("3 sec");
    expect(durationLabel(90)).toBe("1 min 30 sec");
    expect(durationLabel(900)).toBe("15 min");
  });

  it("names resources from their ARNs", () => {
    expect(resourceNameOf("arn:aws:sqs:us-east-1:000000000000:orders")).toBe("orders");
    expect(resourceNameOf("arn:aws:dynamodb:us-east-1:000000000000:table/ptab/stream/2026-12-24T11:31:55.912")).toBe("ptab");
    expect(resourceNameOf("arn:aws:s3:::my-bucket")).toBe("my-bucket");
  });
});

describe("parseReport", () => {
  it("reads the REPORT line of text logs", () => {
    const logs = "START RequestId: r1 Version: $LATEST\nhi\nEND RequestId: r1\nREPORT RequestId: r1\tDuration: 8.36 ms\tBilled Duration: 9 ms\tMemory Size: 128 MB\tMax Memory Used: 67 MB\tInit Duration: 150.10 ms\t\n";
    expect(parseReport(logs)).toEqual({
      requestId: "r1",
      duration: "8.36 ms",
      billedDuration: "9 ms",
      memorySize: "128 MB",
      maxMemoryUsed: "67 MB",
      initDuration: "150.10 ms",
    });
  });

  it("reads the platform.report record of JSON logs", () => {
    const logs = JSON.stringify({ type: "platform.report", record: { requestId: "r2", metrics: { durationMs: 0.41, billedDurationMs: 1, memorySizeMB: 256, maxMemoryUsedMB: 1 } } });
    expect(parseReport(logs)).toMatchObject({ requestId: "r2", duration: "0.41 ms", billedDuration: "1 ms", memorySize: "256 MB", initDuration: undefined });
  });
});
