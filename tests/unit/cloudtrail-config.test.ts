import { describe, expect, it } from "vitest";
import {
  buildConfigBucketPolicyStatements,
  complianceStatusIndicator,
  configRuleFormError,
  configSetupFormError,
} from "@/lib/aws-config";
import {
  buildCloudTrailBucketPolicyStatements,
  eventDataStoreFormError,
  parseCloudTrailEventJson,
  trailFormError,
} from "@/lib/cloudtrail";

describe("CloudTrail helpers & validators", () => {
  it("builds CloudTrail S3 bucket policy statements and parses event JSON", () => {
    const stmts = buildCloudTrailBucketPolicyStatements("audit-logs");
    expect(stmts).toHaveLength(2);
    expect(stmts[0].Action).toBe("s3:GetBucketAcl");
    expect(stmts[1].Resource).toBe("arn:aws:s3:::audit-logs/*");

    expect(parseCloudTrailEventJson('{"eventName":"CreateBucket"}')?.eventName).toBe("CreateBucket");
    expect(parseCloudTrailEventJson("not-json")).toBeUndefined();
    expect(parseCloudTrailEventJson(undefined)).toBeUndefined();
  });

  it("validates trail and event data store forms", () => {
    expect(trailFormError({ name: "ab", s3BucketName: "audit-bkt" })).toBeTruthy();
    expect(trailFormError({ name: "org-trail", s3BucketName: "Bad_Bucket" })).toBeTruthy();
    expect(trailFormError({ name: "org-trail", s3BucketName: "audit-bkt" })).toBeNull();

    expect(eventDataStoreFormError({ name: "eds", retentionPeriod: 3 })).toBeTruthy();
    expect(eventDataStoreFormError({ name: "audit-lake", retentionPeriod: 90 })).toBeNull();
  });
});

describe("AWS Config helpers & validators", () => {
  it("builds Config bucket policy statements and maps compliance statuses", () => {
    const stmts = buildConfigBucketPolicyStatements("cfg-bkt");
    expect(stmts).toHaveLength(2);
    expect(stmts[0].Resource).toBe("arn:aws:s3:::cfg-bkt");
    expect(stmts[1].Resource).toBe("arn:aws:s3:::cfg-bkt/*");

    expect(complianceStatusIndicator("COMPLIANT")).toEqual({ type: "success", label: "Compliant" });
    expect(complianceStatusIndicator("NON_COMPLIANT")).toEqual({ type: "error", label: "Noncompliant" });
    expect(complianceStatusIndicator("NOT_APPLICABLE").type).toBe("stopped");
    expect(complianceStatusIndicator("INSUFFICIENT_DATA").type).toBe("pending");
  });

  it("validates Config setup and rule forms", () => {
    expect(configSetupFormError({ s3BucketName: "" })).toBeTruthy();
    expect(configSetupFormError({ s3BucketName: "cfg-bkt" })).toBeNull();

    expect(
      configRuleFormError({
        name: "s3-ver",
        owner: "AWS",
        sourceIdentifier: "S3_BUCKET_VERSIONING_ENABLED",
      }),
    ).toBeNull();
    expect(
      configRuleFormError({
        name: "req-tags",
        owner: "AWS",
        sourceIdentifier: "REQUIRED_TAGS",
        inputParameters: "not json",
      }),
    ).toBeTruthy();
    expect(
      configRuleFormError({
        name: "req-tags",
        owner: "AWS",
        sourceIdentifier: "REQUIRED_TAGS",
        inputParameters: '{"tag1Key":"Env"}',
      }),
    ).toBeNull();
  });
});
