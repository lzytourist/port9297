import { describe, expect, it } from "vitest";
import {
  accountTrustPolicy,
  generatePassword,
  NEW_POLICY,
  NEW_TRUST_POLICY,
  passwordError,
  policyDocumentError,
  serviceTrustPolicy,
  tagsError,
} from "@/lib/iam";

describe("IAM passwords", () => {
  it("follows the default password policy", () => {
    expect(passwordError("short1A")).toMatch(/8/);
    expect(passwordError("alllowercase1")).toMatch(/three/);
    expect(passwordError("Lower1case")).toBeNull();
    expect(passwordError("Same1name!", "Same1name!")).toMatch(/user name/);
  });

  it("generates passwords the policy accepts", () => {
    for (let i = 0; i < 50; i++) expect(passwordError(generatePassword())).toBeNull();
  });
});

describe("IAM policy documents", () => {
  it("starts the editors with documents that still need filling in", () => {
    expect(policyDocumentError(NEW_POLICY)).toMatch(/Action/);
    expect(policyDocumentError(NEW_TRUST_POLICY, { trust: true })).toMatch(/Principal/);
  });

  it("builds trust policies the trust check accepts", () => {
    expect(policyDocumentError(JSON.stringify(serviceTrustPolicy("lambda.amazonaws.com")), { trust: true })).toBeNull();
    const plain = accountTrustPolicy("123456789012", {});
    expect(policyDocumentError(JSON.stringify(plain), { trust: true })).toBeNull();
    expect(plain.Statement[0]).not.toHaveProperty("Condition");
    const strict = accountTrustPolicy("123456789012", { externalId: "x-1", requireMfa: true });
    expect(strict.Statement[0]).toMatchObject({
      Principal: { AWS: "arn:aws:iam::123456789012:root" },
      Condition: { StringEquals: { "sts:ExternalId": "x-1" }, Bool: { "aws:MultiFactorAuthPresent": "true" } },
    });
  });
});

describe("IAM tags", () => {
  it("rejects empty, reserved and repeated keys", () => {
    expect(tagsError([{ key: "team", value: "" }])).toBeNull();
    expect(tagsError([{ key: "", value: "x" }])).toMatch(/key/);
    expect(tagsError([{ key: "aws:x", value: "" }])).toMatch(/aws:/);
    expect(tagsError([{ key: "a", value: "1" }, { key: "a", value: "2" }])).toMatch(/once/);
  });
});
