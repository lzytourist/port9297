import "server-only";
import {
  HEALTH_CHECK_TYPES,
  healthCheckFormError,
  hostedZoneNameError,
  RECORD_TYPES,
  recordFormError,
  ROUTING_POLICIES,
  type DnsRecordItem,
  type HealthCheckType,
  type RecordType,
  type RoutingPolicy,
  type TagPair,
} from "@/lib/route53";
import { HttpError } from "@/server/http";
import { obj } from "@/server/routes/sqs";
import type { CreateHealthCheckInput, RecordPayloadInput } from "@/server/services/route53";

export { obj };

const bad = (message: string) => new HttpError(400, "ValidationException", message);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const check = <T,>(value: T, problem: string | null): T => {
  if (problem) throw bad(problem);
  return value;
};

const VALID_RECORD_TYPES = new Set<string>(RECORD_TYPES);
const VALID_POLICIES = new Set<string>(ROUTING_POLICIES);
const VALID_HC_TYPES = new Set<string>(HEALTH_CHECK_TYPES);

export function queryParam(request: Request, key: string, label: string): string {
  const val = new URL(request.url).searchParams.get(key)?.trim() ?? "";
  if (!val) throw bad(`Specify ${label}.`);
  return val;
}

export function tagsParam(v: unknown): TagPair[] {
  return (Array.isArray(v) ? v : [])
    .map((x) => ({ key: str(obj(x).key).trim(), value: str(obj(x).value) }))
    .filter((t) => Boolean(t.key));
}

export function createHostedZoneParam(v: unknown) {
  const x = obj(v);
  const name = check(str(x.name).trim(), hostedZoneNameError(str(x.name).trim()));
  const privateZone = x.privateZone === true;
  const vpcId = str(x.vpcId).trim() || undefined;
  const vpcRegion = str(x.vpcRegion).trim() || undefined;
  if (privateZone && !vpcId) throw bad("Select a VPC to associate with the private hosted zone.");
  return {
    name,
    comment: str(x.comment).trim() || undefined,
    privateZone,
    vpcId,
    vpcRegion,
    tags: tagsParam(x.tags),
  };
}

export function recordPayloadParam(v: unknown, zoneName: string): RecordPayloadInput {
  const x = obj(v);
  const typeRaw = str(x.type).toUpperCase();
  const type: RecordType = VALID_RECORD_TYPES.has(typeRaw) ? (typeRaw as RecordType) : "A";
  const policyRaw = str(x.routingPolicy).toUpperCase();
  const routingPolicy: RoutingPolicy = VALID_POLICIES.has(policyRaw) ? (policyRaw as RoutingPolicy) : "SIMPLE";
  const isAlias = x.isAlias === true;

  const values = (Array.isArray(x.values) ? x.values : [])
    .filter((item): item is string => typeof item === "string")
    .map((s) => s.trim())
    .filter(Boolean);

  const aliasObj = x.aliasTarget ? obj(x.aliasTarget) : null;
  const aliasTarget =
    isAlias && aliasObj
      ? {
          hostedZoneId: str(aliasObj.hostedZoneId).trim(),
          dnsName: str(aliasObj.dnsName).trim(),
          evaluateTargetHealth: aliasObj.evaluateTargetHealth === true,
        }
      : undefined;

  const ttl = !isAlias ? Math.round(num(x.ttl, 300)) : undefined;
  const setIdentifier = str(x.setIdentifier).trim() || undefined;
  const weight = routingPolicy === "WEIGHTED" ? Math.round(num(x.weight, 0)) : undefined;
  const region = routingPolicy === "LATENCY" ? str(x.region).trim() || undefined : undefined;
  const failover: "PRIMARY" | "SECONDARY" | undefined =
    routingPolicy === "FAILOVER"
      ? x.failover === "SECONDARY"
        ? "SECONDARY"
        : "PRIMARY"
      : undefined;
  const healthCheckId = str(x.healthCheckId).trim() || undefined;

  const rec: RecordPayloadInput = {
    name: str(x.name).trim(),
    type,
    routingPolicy,
    isAlias,
    ttl,
    values,
    aliasTarget,
    setIdentifier,
    weight,
    region,
    failover,
    healthCheckId,
  };

  check(rec, recordFormError({ ...rec, zoneName }));
  return rec;
}

export function existingRecordParam(v: unknown): DnsRecordItem {
  const x = obj(v);
  const typeRaw = str(x.type).toUpperCase();
  const type: RecordType = VALID_RECORD_TYPES.has(typeRaw) ? (typeRaw as RecordType) : "A";
  const policyRaw = str(x.routingPolicy).toUpperCase();
  const routingPolicy: RoutingPolicy = VALID_POLICIES.has(policyRaw) ? (policyRaw as RoutingPolicy) : "SIMPLE";
  const aliasObj = x.aliasTarget ? obj(x.aliasTarget) : null;
  return {
    key: str(x.key),
    name: str(x.name),
    type,
    routingPolicy,
    isAlias: x.isAlias === true,
    ttl: typeof x.ttl === "number" ? x.ttl : undefined,
    values: Array.isArray(x.values) ? x.values.filter((s): s is string => typeof s === "string") : [],
    aliasTarget: aliasObj
      ? {
          hostedZoneId: str(aliasObj.hostedZoneId),
          dnsName: str(aliasObj.dnsName),
          evaluateTargetHealth: aliasObj.evaluateTargetHealth === true,
        }
      : undefined,
    setIdentifier: str(x.setIdentifier) || undefined,
    weight: typeof x.weight === "number" ? x.weight : undefined,
    region: str(x.region) || undefined,
    failover: x.failover === "PRIMARY" || x.failover === "SECONDARY" ? x.failover : undefined,
    multiValueAnswer: x.multiValueAnswer === true || undefined,
    healthCheckId: str(x.healthCheckId) || undefined,
    isDefaultZoneRecord: x.isDefaultZoneRecord === true,
  };
}

export function createHealthCheckParam(v: unknown): CreateHealthCheckInput {
  const x = obj(v);
  const typeRaw = str(x.type).toUpperCase();
  const type: HealthCheckType = VALID_HC_TYPES.has(typeRaw) ? (typeRaw as HealthCheckType) : "HTTP";
  const endpointMode: "ip" | "fqdn" = x.endpointMode === "fqdn" ? "fqdn" : "ip";
  const ipAddress = endpointMode === "ip" ? str(x.ipAddress).trim() : undefined;
  const fqdn = endpointMode === "fqdn" ? str(x.fqdn).trim() : undefined;
  const port = Math.round(num(x.port, type.startsWith("HTTPS") ? 443 : 80));
  const requestInterval: 10 | 30 = x.requestInterval === 10 ? 10 : 30;
  const failureThreshold = Math.round(num(x.failureThreshold, 3));
  const searchString = str(x.searchString).trim() || undefined;

  check(
    true,
    healthCheckFormError({
      type,
      endpointMode,
      ipAddress,
      fqdn,
      port,
      requestInterval,
      failureThreshold,
      searchString,
    }),
  );

  return {
    name: str(x.name).trim() || undefined,
    type,
    ipAddress,
    fqdn,
    port,
    resourcePath: str(x.resourcePath).trim() || undefined,
    searchString,
    requestInterval,
    failureThreshold,
    inverted: x.inverted === true,
    tags: tagsParam(x.tags),
  };
}
