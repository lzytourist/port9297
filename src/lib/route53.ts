/**
 * Shared types, DNS normalization helpers, status indicators, and validators
 * for Amazon Route 53 (Hosted Zones, DNS Record Sets, TestDNSAnswer, and Health Checks).
 * Pure functions: safe in browser and server.
 */

export interface TagPair {
  key: string;
  value: string;
}

// ---------- Constants & Types ----------

export const RECORD_TYPES = [
  "A",
  "AAAA",
  "CNAME",
  "TXT",
  "MX",
  "NS",
  "PTR",
  "SRV",
  "SPF",
  "CAA",
  "SOA",
] as const;

export type RecordType = (typeof RECORD_TYPES)[number];

export const ROUTING_POLICIES = ["SIMPLE", "WEIGHTED", "LATENCY", "FAILOVER", "MULTIVALUE"] as const;
export type RoutingPolicy = (typeof ROUTING_POLICIES)[number];

export interface HostedZoneSummary {
  id: string;
  name: string;
  privateZone: boolean;
  recordCount: number;
  comment?: string;
}

export interface HostedZoneVpc {
  vpcId: string;
  vpcRegion: string;
}

export interface RecordAliasTarget {
  hostedZoneId: string;
  dnsName: string;
  evaluateTargetHealth: boolean;
}

export interface DnsRecordItem {
  key: string;
  name: string;
  type: RecordType;
  routingPolicy: RoutingPolicy;
  isAlias: boolean;
  ttl?: number;
  values: string[];
  aliasTarget?: RecordAliasTarget;
  setIdentifier?: string;
  weight?: number;
  region?: string;
  failover?: "PRIMARY" | "SECONDARY";
  multiValueAnswer?: boolean;
  healthCheckId?: string;
  isDefaultZoneRecord: boolean;
}

export interface HostedZoneDetails extends HostedZoneSummary {
  nameServers: string[];
  vpcs: HostedZoneVpc[];
  records: DnsRecordItem[];
  tags: TagPair[];
}

export interface AliasTargetCandidate {
  kind: "alb" | "nlb" | "cloudfront" | "s3";
  label: string;
  dnsName: string;
  hostedZoneId: string;
  description: string;
}

export interface DnsTestAnswer {
  nameserver: string;
  recordName: string;
  recordType: string;
  recordData: string[];
  responseCode: string;
  protocol: string;
}

export const HEALTH_CHECK_TYPES = [
  "HTTP",
  "HTTPS",
  "HTTP_STR_MATCH",
  "HTTPS_STR_MATCH",
  "TCP",
] as const;

export type HealthCheckType = (typeof HEALTH_CHECK_TYPES)[number];

export interface HealthCheckObservationItem {
  region: string;
  ipAddress: string;
  status: string;
  healthy: boolean;
  checkedAt?: string;
}

export interface HealthCheckSummary {
  id: string;
  name: string;
  type: HealthCheckType;
  ipAddress?: string;
  fqdn?: string;
  port: number;
  resourcePath?: string;
  searchString?: string;
  requestInterval: 10 | 30;
  failureThreshold: number;
  inverted: boolean;
  disabled: boolean;
  overallStatus: "Healthy" | "Unhealthy" | "Disabled" | "Unknown";
  healthyCheckers: number;
  totalCheckers: number;
  version: number;
}

export interface HealthCheckDetails extends HealthCheckSummary {
  observations: HealthCheckObservationItem[];
  tags: TagPair[];
}

// ---------- Normalization & Formatting Helpers ----------

export function cleanZoneId(raw: string): string {
  return raw.trim().replace(/^\/hostedzone\//, "");
}

export function ensureTrailingDot(domain: string): string {
  const d = domain.trim();
  if (!d) return "";
  return d.endsWith(".") ? d : `${d}.`;
}

export function stripTrailingDot(domain: string): string {
  return domain.trim().replace(/\.+$/, "");
}

export function fullRecordName(subdomainOrFqdn: string, zoneName: string): string {
  const zone = stripTrailingDot(zoneName).toLowerCase();
  const sub = stripTrailingDot(subdomainOrFqdn).toLowerCase();
  if (!sub || sub === "@") return `${zone}.`;
  if (sub === zone || sub.endsWith(`.${zone}`)) return `${sub}.`;
  return `${sub}.${zone}.`;
}

export function relativeRecordPrefix(recordName: string, zoneName: string): string {
  const zone = stripTrailingDot(zoneName).toLowerCase();
  const rec = stripTrailingDot(recordName).toLowerCase();
  if (!rec || rec === zone) return "";
  if (rec.endsWith(`.${zone}`)) return rec.slice(0, -(zone.length + 1));
  return rec;
}

export function ensureTxtQuoted(val: string): string {
  const t = val.trim();
  if (!t) return t;
  if (t.startsWith('"') && t.endsWith('"') && t.length >= 2) return t;
  return `"${t.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export function isDefaultApexRecord(recName: string, recType: string, zoneName: string): boolean {
  const normRec = ensureTrailingDot(recName).toLowerCase();
  const normZone = ensureTrailingDot(zoneName).toLowerCase();
  const t = recType.toUpperCase();
  return normRec === normZone && (t === "NS" || t === "SOA");
}

export function routingPolicyLabel(policy: RoutingPolicy): string {
  switch (policy) {
    case "SIMPLE":
      return "Simple";
    case "WEIGHTED":
      return "Weighted";
    case "LATENCY":
      return "Latency";
    case "FAILOVER":
      return "Failover";
    case "MULTIVALUE":
      return "Multivalue answer";
  }
}

export function healthStatusIndicator(status: string): {
  type: "success" | "error" | "stopped" | "pending";
  label: string;
} {
  const s = status.trim();
  if (s === "Healthy" || s === "NOERROR") return { type: "success", label: s };
  if (s === "Unhealthy" || s === "NXDOMAIN" || s === "SERVFAIL") return { type: "error", label: s };
  if (s === "Disabled") return { type: "stopped", label: s };
  return { type: "pending", label: s || "Unknown" };
}

// ---------- Validators ----------

const DNS_NAME_RE =
  /^(?:\*\.)?[a-zA-Z0-9_](?:[a-zA-Z0-9_-]{0,61}[a-zA-Z0-9_])?(?:\.[a-zA-Z0-9_](?:[a-zA-Z0-9_-]{0,61}[a-zA-Z0-9_])?)*\.?$/;

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export function isValidIpv4(ip: string): boolean {
  const m = IPV4_RE.exec(ip.trim());
  if (!m) return false;
  return [m[1], m[2], m[3], m[4]].every((oct) => {
    const n = Number(oct);
    return n >= 0 && n <= 255;
  });
}

export function domainNameError(domain: string): string | null {
  const clean = stripTrailingDot(domain);
  if (!clean) return "Enter a domain name.";
  if (clean.length > 253) return "Domain name must be 253 characters or fewer.";
  if (!DNS_NAME_RE.test(clean)) {
    return "Domain name contains invalid characters or label format.";
  }
  return null;
}

export function hostedZoneNameError(domain: string): string | null {
  const clean = stripTrailingDot(domain);
  if (clean.startsWith("*.")) return "Hosted zone name cannot start with a wildcard (*.).";
  const err = domainNameError(clean);
  if (err) return err;
  if (!clean.includes(".")) return "Enter a domain name with at least one dot (for example, example.com).";
  return null;
}

export interface RecordFormValidationInput {
  name: string;
  zoneName: string;
  type: RecordType;
  routingPolicy: RoutingPolicy;
  isAlias: boolean;
  ttl?: number;
  values: string[];
  aliasTarget?: RecordAliasTarget;
  setIdentifier?: string;
  weight?: number;
  region?: string;
  failover?: "PRIMARY" | "SECONDARY";
}

export function recordFormError(input: RecordFormValidationInput): string | null {
  const fqdn = fullRecordName(input.name, input.zoneName);
  const nameErr = domainNameError(fqdn);
  if (nameErr) return nameErr;

  if (input.isAlias) {
    if (input.routingPolicy === "MULTIVALUE") {
      return "Multivalue answer routing cannot be used with Alias records.";
    }
    if (!input.aliasTarget?.hostedZoneId.trim() || !input.aliasTarget?.dnsName.trim()) {
      return "Choose an alias target (or enter both Hosted Zone ID and Target DNS name).";
    }
  } else {
    if (input.ttl === undefined || !Number.isInteger(input.ttl) || input.ttl < 0 || input.ttl > 2147483647) {
      return "TTL must be a whole number between 0 and 2,147,483,647 seconds.";
    }
    if (!input.values.some((v) => v.trim().length > 0)) {
      return "Enter at least one record value.";
    }
  }

  if (input.routingPolicy !== "SIMPLE") {
    const sid = input.setIdentifier?.trim() ?? "";
    if (!sid || sid.length > 128) {
      return "Enter a Record ID (SetIdentifier) of 1 to 128 characters for non-simple routing policies.";
    }
  }

  if (input.routingPolicy === "WEIGHTED") {
    if (input.weight === undefined || !Number.isInteger(input.weight) || input.weight < 0 || input.weight > 255) {
      return "Weight must be a whole number between 0 and 255.";
    }
  }
  if (input.routingPolicy === "LATENCY" && !input.region?.trim()) {
    return "Choose an AWS Region for latency-based routing.";
  }
  if (input.routingPolicy === "FAILOVER" && input.failover !== "PRIMARY" && input.failover !== "SECONDARY") {
    return "Choose PRIMARY or SECONDARY for failover routing.";
  }

  return null;
}

export interface HealthCheckFormValidationInput {
  type: HealthCheckType;
  endpointMode: "ip" | "fqdn";
  ipAddress?: string;
  fqdn?: string;
  port: number;
  requestInterval: number;
  failureThreshold: number;
  searchString?: string;
}

export function healthCheckFormError(input: HealthCheckFormValidationInput): string | null {
  if (input.endpointMode === "ip") {
    if (!isValidIpv4(input.ipAddress ?? "")) return "Enter a valid IPv4 address (for example, 127.0.0.1).";
  } else {
    const err = domainNameError(input.fqdn ?? "");
    if (err) return err;
  }
  if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) {
    return "Port must be a whole number between 1 and 65535.";
  }
  if (input.requestInterval !== 10 && input.requestInterval !== 30) {
    return "Request interval must be 10 or 30 seconds.";
  }
  if (!Number.isInteger(input.failureThreshold) || input.failureThreshold < 1 || input.failureThreshold > 10) {
    return "Failure threshold must be a whole number between 1 and 10.";
  }
  if (input.type === "HTTP_STR_MATCH" || input.type === "HTTPS_STR_MATCH") {
    const s = input.searchString?.trim() ?? "";
    if (!s || s.length > 255) return "Enter a search string (1 to 255 characters) for string matching health checks.";
  }
  return null;
}
