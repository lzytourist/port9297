import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  acmStatusIndicator,
  certIdFromArn,
  importCertificateError,
  matchHostedZoneForDomain,
  requestCertificateError,
} from "@/lib/acm";
import { generateSelfSignedPem } from "@/lib/acm-pem";
import {
  buildOacBucketPolicyStatement,
  cfFunctionFormError,
  cfStatusIndicator,
  distributionFormError,
  oacFormError,
  parseHostAndPort,
  parseS3BucketFromOriginDomain,
} from "@/lib/cloudfront";

describe("ACM helpers & pure-Node self-signed PEM generator", () => {
  it("extracts certificate IDs and maps status indicators", () => {
    expect(certIdFromArn("arn:aws:acm:us-east-1:000000000000:certificate/abc-123")).toBe("abc-123");
    expect(acmStatusIndicator("ISSUED")).toEqual({ type: "success", label: "Issued" });
    expect(acmStatusIndicator("PENDING_VALIDATION")).toEqual({ type: "pending", label: "Pending validation" });
    expect(acmStatusIndicator("EXPIRED").type).toBe("error");
    expect(acmStatusIndicator("REVOKED").type).toBe("stopped");
  });

  it("matches certificate domains and wildcards to the most specific Route 53 hosted zone", () => {
    const zones = [
      { id: "ZROOT", name: "example.com.", privateZone: false },
      { id: "ZSUBPRIV", name: "cdn.example.com.", privateZone: true },
      { id: "ZSUBPUB", name: "cdn.example.com.", privateZone: false },
    ];
    expect(matchHostedZoneForDomain("*.example.com", zones)?.id).toBe("ZROOT");
    expect(matchHostedZoneForDomain("assets.cdn.example.com", zones)?.id).toBe("ZSUBPUB");
    expect(matchHostedZoneForDomain("other.org", zones)).toBeNull();
  });

  it("validates certificate request and import inputs", () => {
    expect(requestCertificateError({ domainName: "", subjectAlternativeNames: [] })).toBeTruthy();
    expect(requestCertificateError({ domainName: "cdn.app.local", subjectAlternativeNames: ["*.app.local"] })).toBeNull();
    expect(requestCertificateError({ domainName: "cdn.app.local", subjectAlternativeNames: ["not a domain"] })).toBeTruthy();

    expect(importCertificateError({ certificatePem: "bad", privateKeyPem: "bad" })).toBeTruthy();
  });

  it("generates a valid self-signed RSA-2048 X.509 PEM pair verifiable by node:crypto", () => {
    const { certificatePem, privateKeyPem } = generateSelfSignedPem("cdn.app.local");
    expect(importCertificateError({ certificatePem, privateKeyPem })).toBeNull();
    const x509 = new crypto.X509Certificate(certificatePem);
    expect(x509.subject).toContain("CN=cdn.app.local");
    expect(x509.checkPrivateKey(crypto.createPrivateKey(privateKeyPem))).toBe(true);
  });
});

describe("CloudFront helpers & validators", () => {
  it("maps distribution status and parses S3 origin domains & host:port endpoints", () => {
    expect(cfStatusIndicator("Deployed", true)).toEqual({ type: "success", label: "Deployed" });
    expect(cfStatusIndicator("Deployed", false)).toEqual({ type: "stopped", label: "Disabled" });
    expect(cfStatusIndicator("InProgress", true)).toEqual({ type: "in-progress", label: "Deploying" });

    expect(parseS3BucketFromOriginDomain("my-assets.s3.us-east-1.amazonaws.com")).toBe("my-assets");
    expect(parseS3BucketFromOriginDomain("127.0.0.1")).toBeNull();

    expect(parseHostAndPort("127.0.0.1:43210")).toEqual({ host: "127.0.0.1", port: 43210 });
    expect(parseHostAndPort("http://origin.local:8080/api")).toEqual({ host: "origin.local", port: 8080 });
    expect(parseHostAndPort("example.com", 443)).toEqual({ host: "example.com", port: 443 });
  });

  it("builds OAC S3 bucket policy statements and validates forms", () => {
    const stmt = buildOacBucketPolicyStatement("site-bkt", "arn:aws:cloudfront::000000000000:distribution/E123");
    expect(stmt.Principal.Service).toBe("cloudfront.amazonaws.com");
    expect(stmt.Resource).toBe("arn:aws:s3:::site-bkt/*");
    expect(stmt.Condition.StringEquals["AWS:SourceArn"]).toBe("arn:aws:cloudfront::000000000000:distribution/E123");

    expect(distributionFormError({ originKind: "s3", s3Bucket: "" })).toBeTruthy();
    expect(distributionFormError({ originKind: "s3", s3Bucket: "site-bkt" })).toBeNull();
    expect(distributionFormError({ originKind: "alb", albDnsName: "127.0.0.1:40000" })).toBeNull();
    expect(oacFormError({ name: "" })).toBeTruthy();
    expect(oacFormError({ name: "my-oac" })).toBeNull();
    expect(cfFunctionFormError({ name: "bad name!", code: "function handler(e){return e.request;}" })).toBeTruthy();
    expect(cfFunctionFormError({ name: "add-headers", code: "function handler(e){return e.response;}" })).toBeNull();
  });
});
