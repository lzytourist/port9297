import { describe, expect, it } from "vitest";
import {
  cleanZoneId,
  domainNameError,
  ensureTrailingDot,
  ensureTxtQuoted,
  fullRecordName,
  healthCheckFormError,
  healthStatusIndicator,
  hostedZoneNameError,
  isDefaultApexRecord,
  isValidIpv4,
  recordFormError,
  relativeRecordPrefix,
  routingPolicyLabel,
  stripTrailingDot,
} from "@/lib/route53";

describe("Route 53 normalization and formatting helpers", () => {
  it("normalizes hosted zone IDs and domain names", () => {
    expect(cleanZoneId("/hostedzone/ZNQFT8S1DAV4995")).toBe("ZNQFT8S1DAV4995");
    expect(cleanZoneId("ZNQFT8S1DAV4995")).toBe("ZNQFT8S1DAV4995");
    expect(ensureTrailingDot("example.com")).toBe("example.com.");
    expect(ensureTrailingDot("example.com.")).toBe("example.com.");
    expect(stripTrailingDot("example.com.")).toBe("example.com");

    expect(fullRecordName("", "example.com.")).toBe("example.com.");
    expect(fullRecordName("@", "example.com.")).toBe("example.com.");
    expect(fullRecordName("api", "example.com.")).toBe("api.example.com.");
    expect(fullRecordName("api.example.com", "example.com.")).toBe("api.example.com.");
    expect(fullRecordName("*.apps", "example.com.")).toBe("*.apps.example.com.");

    expect(relativeRecordPrefix("example.com.", "example.com.")).toBe("");
    expect(relativeRecordPrefix("api.example.com.", "example.com.")).toBe("api");
    expect(relativeRecordPrefix("v1.api.example.com.", "example.com.")).toBe("v1.api");
  });

  it("quotes TXT values and detects default apex NS/SOA records", () => {
    expect(ensureTxtQuoted("v=spf1 -all")).toBe('"v=spf1 -all"');
    expect(ensureTxtQuoted('"already quoted"')).toBe('"already quoted"');

    expect(isDefaultApexRecord("example.com.", "NS", "example.com.")).toBe(true);
    expect(isDefaultApexRecord("example.com.", "SOA", "example.com.")).toBe(true);
    expect(isDefaultApexRecord("example.com.", "A", "example.com.")).toBe(false);
    expect(isDefaultApexRecord("sub.example.com.", "NS", "example.com.")).toBe(false);
  });

  it("formats routing policies and health check status indicators", () => {
    expect(routingPolicyLabel("SIMPLE")).toBe("Simple");
    expect(routingPolicyLabel("MULTIVALUE")).toBe("Multivalue answer");

    expect(healthStatusIndicator("Healthy")).toEqual({ type: "success", label: "Healthy" });
    expect(healthStatusIndicator("NOERROR")).toEqual({ type: "success", label: "NOERROR" });
    expect(healthStatusIndicator("Unhealthy")).toEqual({ type: "error", label: "Unhealthy" });
    expect(healthStatusIndicator("Disabled")).toEqual({ type: "stopped", label: "Disabled" });
    expect(healthStatusIndicator("Unknown")).toEqual({ type: "pending", label: "Unknown" });
  });
});

describe("Route 53 validators", () => {
  it("validates domain names, hosted zone names, and IPv4 addresses", () => {
    expect(domainNameError("api.example.com")).toBeNull();
    expect(domainNameError("*.example.com")).toBeNull();
    expect(domainNameError("_verify.example.com")).toBeNull();
    expect(domainNameError("")).toMatch(/Enter/);
    expect(domainNameError("bad domain!")).toMatch(/invalid/);

    expect(hostedZoneNameError("example.com")).toBeNull();
    expect(hostedZoneNameError("internal.local")).toBeNull();
    expect(hostedZoneNameError("*.example.com")).toMatch(/wildcard/);
    expect(hostedZoneNameError("localhost")).toMatch(/at least one dot/);

    expect(isValidIpv4("127.0.0.1")).toBe(true);
    expect(isValidIpv4("256.0.0.1")).toBe(false);
    expect(isValidIpv4("1.2.3")).toBe(false);
  });

  it("validates Simple, Alias, Weighted, Latency, Failover, and Multivalue records", () => {
    expect(
      recordFormError({
        name: "api",
        zoneName: "example.com.",
        type: "A",
        routingPolicy: "SIMPLE",
        isAlias: false,
        ttl: 300,
        values: ["10.0.1.10"],
      }),
    ).toBeNull();

    expect(
      recordFormError({
        name: "api",
        zoneName: "example.com.",
        type: "A",
        routingPolicy: "SIMPLE",
        isAlias: false,
        ttl: -1,
        values: ["10.0.1.10"],
      }),
    ).toMatch(/TTL/);

    expect(
      recordFormError({
        name: "app",
        zoneName: "example.com.",
        type: "A",
        routingPolicy: "SIMPLE",
        isAlias: true,
        values: [],
        aliasTarget: { hostedZoneId: "Z35SXDOTRQ7X7K", dnsName: "127.0.0.1:44163", evaluateTargetHealth: false },
      }),
    ).toBeNull();

    expect(
      recordFormError({
        name: "app",
        zoneName: "example.com.",
        type: "A",
        routingPolicy: "MULTIVALUE",
        isAlias: true,
        values: [],
        setIdentifier: "mv1",
        aliasTarget: { hostedZoneId: "Z35SXDOTRQ7X7K", dnsName: "127.0.0.1:44163", evaluateTargetHealth: false },
      }),
    ).toMatch(/Multivalue/);

    expect(
      recordFormError({
        name: "canary",
        zoneName: "example.com.",
        type: "A",
        routingPolicy: "WEIGHTED",
        isAlias: false,
        ttl: 60,
        values: ["10.0.2.1"],
        setIdentifier: "blue",
        weight: 90,
      }),
    ).toBeNull();
    expect(
      recordFormError({
        name: "canary",
        zoneName: "example.com.",
        type: "A",
        routingPolicy: "WEIGHTED",
        isAlias: false,
        ttl: 60,
        values: ["10.0.2.1"],
        setIdentifier: "",
        weight: 90,
      }),
    ).toMatch(/Record ID/);
    expect(
      recordFormError({
        name: "canary",
        zoneName: "example.com.",
        type: "A",
        routingPolicy: "WEIGHTED",
        isAlias: false,
        ttl: 60,
        values: ["10.0.2.1"],
        setIdentifier: "blue",
        weight: 300,
      }),
    ).toMatch(/0 and 255/);

    expect(
      recordFormError({
        name: "lat",
        zoneName: "example.com.",
        type: "A",
        routingPolicy: "LATENCY",
        isAlias: false,
        ttl: 60,
        values: ["10.0.2.1"],
        setIdentifier: "east",
        region: "us-east-1",
      }),
    ).toBeNull();

    expect(
      recordFormError({
        name: "ha",
        zoneName: "example.com.",
        type: "A",
        routingPolicy: "FAILOVER",
        isAlias: false,
        ttl: 60,
        values: ["10.0.3.1"],
        setIdentifier: "p1",
        failover: "PRIMARY",
      }),
    ).toBeNull();
  });

  it("validates health check configurations", () => {
    expect(
      healthCheckFormError({
        type: "HTTP",
        endpointMode: "ip",
        ipAddress: "127.0.0.1",
        port: 8080,
        requestInterval: 10,
        failureThreshold: 3,
      }),
    ).toBeNull();
    expect(
      healthCheckFormError({
        type: "HTTP",
        endpointMode: "ip",
        ipAddress: "999.1.1.1",
        port: 80,
        requestInterval: 30,
        failureThreshold: 3,
      }),
    ).toMatch(/IPv4/);
    expect(
      healthCheckFormError({
        type: "HTTP_STR_MATCH",
        endpointMode: "fqdn",
        fqdn: "api.example.com",
        port: 80,
        requestInterval: 30,
        failureThreshold: 3,
        searchString: "",
      }),
    ).toMatch(/search string/);
    expect(
      healthCheckFormError({
        type: "TCP",
        endpointMode: "ip",
        ipAddress: "127.0.0.1",
        port: 70000,
        requestInterval: 30,
        failureThreshold: 3,
      }),
    ).toMatch(/Port/);
  });
});
