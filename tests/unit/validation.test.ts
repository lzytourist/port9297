import { describe, expect, it } from "vitest";
import { attributeValueError, displayValue, itemError, keyOf, tableNameError } from "@/lib/dynamodb";
import { iamNameError, policyDocumentError } from "@/lib/iam";
import { logGroupNameError, retentionLabel } from "@/lib/logs";

const keys = [
  { name: "pk", type: "S" as const },
  { name: "sk", type: "N" as const },
];

describe("DynamoDB items", () => {
  it("accepts typed values, including nested lists and maps", () => {
    expect(
      itemError(
        { pk: { S: "a" }, sk: { N: "1" }, tags: { SS: ["x"] }, doc: { M: { list: { L: [{ BOOL: true }, { NULL: true }] } } } },
        keys,
      ),
    ).toBeNull();
  });

  it("requires every key attribute with the right type", () => {
    expect(itemError({ pk: { S: "a" } }, keys)).toBe('The item needs its key attribute "sk".');
    expect(itemError({ pk: { S: "a" }, sk: { S: "1" } }, keys)).toBe('"sk" must be of type N.');
  });

  it("names the path of a bad nested value", () => {
    expect(attributeValueError({ M: { a: { L: [{ N: "x" }] } } }, "doc")).toMatch(/^doc\.a\[0\]: N must be a number/);
    expect(attributeValueError({ S: "a", N: "1" }, "v")).toMatch(/exactly one type key/);
    expect(attributeValueError({ SS: ["a", "a"] }, "v")).toBe("v: sets can't contain duplicates.");
    expect(attributeValueError("text", "v")).toMatch(/expected a typed value/);
  });

  it("shows values briefly and extracts keys", () => {
    expect(displayValue({ L: [{ S: "a" }] })).toBe("[1 item]");
    expect(displayValue({ M: {} })).toBe("{0 attributes}");
    expect(keyOf({ pk: { S: "a" }, sk: { N: "1" }, other: { S: "x" } }, keys)).toEqual({ pk: { S: "a" }, sk: { N: "1" } });
  });

  it("validates table names", () => {
    expect(tableNameError("ab")).toMatch(/3 to 255/);
    expect(tableNameError("my table")).toMatch(/Use only/);
    expect(tableNameError("Music.v2_test-1")).toBeNull();
  });
});

describe("IAM", () => {
  it("validates names", () => {
    expect(iamNameError("dev+ops@team")).toBeNull();
    expect(iamNameError("has space")).toMatch(/Use only/);
    expect(iamNameError("x".repeat(65))).toMatch(/64/);
  });

  it("checks policy documents", () => {
    const ok = { Version: "2012-10-17", Statement: [{ Effect: "Allow", Action: "s3:*", Resource: "*" }] };
    expect(policyDocumentError(JSON.stringify(ok))).toBeNull();
    expect(policyDocumentError(JSON.stringify({ ...ok, Statement: ok.Statement[0] }))).toBeNull();
    expect(policyDocumentError("{")).toMatch(/^Invalid JSON/);
    expect(policyDocumentError(JSON.stringify({ ...ok, Version: "2020-01-01" }))).toMatch(/Version/);
    expect(policyDocumentError(JSON.stringify({ ...ok, Statement: [{ Effect: "Allow" }] }))).toMatch(/Action/);
  });
});

describe("CloudWatch Logs", () => {
  it("labels retention periods", () => {
    expect(retentionLabel(undefined)).toBe("Never expire");
    expect(retentionLabel(1)).toBe("1 day");
    expect(retentionLabel(14)).toBe("14 days");
    expect(retentionLabel(30)).toBe("1 month");
    expect(retentionLabel(365)).toBe("1 year");
    expect(retentionLabel(1827)).toBe("5 years");
  });

  it("validates log group names", () => {
    expect(logGroupNameError("/aws/lambda/my-fn")).toBeNull();
    expect(logGroupNameError("bad name")).toMatch(/Use only/);
  });
});
