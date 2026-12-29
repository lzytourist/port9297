import "server-only";
import { randomUUID } from "node:crypto";
import { GetMetricDataCommand, type MetricDataQuery } from "@aws-sdk/client-cloudwatch";
import { DescribeLoadBalancersCommand } from "@aws-sdk/client-elastic-load-balancing-v2";
import {
  AssociateVPCWithHostedZoneCommand,
  ChangeResourceRecordSetsCommand,
  ChangeTagsForResourceCommand,
  CreateHealthCheckCommand,
  CreateHostedZoneCommand,
  DeleteHealthCheckCommand,
  DeleteHostedZoneCommand,
  DisassociateVPCFromHostedZoneCommand,
  GetHealthCheckCommand,
  GetHealthCheckStatusCommand,
  GetHostedZoneCommand,
  ListHealthChecksCommand,
  ListHostedZonesCommand,
  ListResourceRecordSetsCommand,
  ListTagsForResourceCommand,
  TestDNSAnswerCommand,
  UpdateHealthCheckCommand,
  UpdateHostedZoneCommentCommand,
  type Change,
  type HealthCheck,
  type HealthCheckObservation,
  type HostedZone,
  type ResourceRecordSet,
  type Route53Client,
  type RRType,
  type VPCRegion,
} from "@aws-sdk/client-route-53";
import {
  cleanZoneId,
  ensureTrailingDot,
  ensureTxtQuoted,
  fullRecordName,
  isDefaultApexRecord,
  type AliasTargetCandidate,
  type DnsRecordItem,
  type DnsTestAnswer,
  type HealthCheckDetails,
  type HealthCheckObservationItem,
  type HealthCheckSummary,
  type HealthCheckType,
  type HostedZoneDetails,
  type HostedZoneSummary,
  type RecordAliasTarget,
  type RecordType,
  type RoutingPolicy,
  type TagPair,
} from "@/lib/route53";
import { CLOUDFRONT_HOSTED_ZONE_ID } from "@/lib/cloudfront";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import { listDistributions } from "@/server/services/cloudfront";
import type { MetricSeries } from "@/server/services/dynamodb-extras";
import { listBuckets, type Target } from "@/server/services/s3";

const r53 = (t: Target): Promise<Route53Client> => getClient("route53", t.port, t.region);
const iso = (d?: Date) => d?.toISOString();

function toZoneSummary(z: HostedZone): HostedZoneSummary {
  return {
    id: cleanZoneId(z.Id ?? ""),
    name: z.Name ?? "",
    privateZone: Boolean(z.Config?.PrivateZone),
    recordCount: z.ResourceRecordSetCount ?? 0,
    comment: z.Config?.Comment || undefined,
  };
}

function inferPolicy(r: ResourceRecordSet): RoutingPolicy {
  if (typeof r.Weight === "number") return "WEIGHTED";
  if (r.Region) return "LATENCY";
  if (r.Failover) return "FAILOVER";
  if (r.MultiValueAnswer) return "MULTIVALUE";
  return "SIMPLE";
}

function toRecordItem(r: ResourceRecordSet, zoneName: string): DnsRecordItem {
  const name = r.Name ?? "";
  const type = (r.Type ?? "A") as RecordType;
  const setIdentifier = r.SetIdentifier || undefined;
  return {
    key: `${name}|${type}|${setIdentifier ?? ""}`,
    name,
    type,
    routingPolicy: inferPolicy(r),
    isAlias: Boolean(r.AliasTarget),
    ttl: r.TTL,
    values: (r.ResourceRecords ?? []).map((x) => x.Value ?? "").filter(Boolean),
    aliasTarget: r.AliasTarget
      ? {
          hostedZoneId: r.AliasTarget.HostedZoneId ?? "",
          dnsName: r.AliasTarget.DNSName ?? "",
          evaluateTargetHealth: Boolean(r.AliasTarget.EvaluateTargetHealth),
        }
      : undefined,
    setIdentifier,
    weight: typeof r.Weight === "number" ? r.Weight : undefined,
    region: r.Region,
    failover: r.Failover === "PRIMARY" || r.Failover === "SECONDARY" ? r.Failover : undefined,
    multiValueAnswer: Boolean(r.MultiValueAnswer) || undefined,
    healthCheckId: r.HealthCheckId || undefined,
    isDefaultZoneRecord: isDefaultApexRecord(name, type, zoneName),
  };
}

export interface RecordPayloadInput {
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
  healthCheckId?: string;
}

function toSdkRecordSet(rec: RecordPayloadInput, zoneName: string): ResourceRecordSet {
  const Name = fullRecordName(rec.name, zoneName);
  const Type = rec.type as RRType;
  const out: ResourceRecordSet = { Name, Type };

  if (rec.isAlias && rec.aliasTarget) {
    out.AliasTarget = {
      HostedZoneId: rec.aliasTarget.hostedZoneId.trim(),
      DNSName: rec.aliasTarget.dnsName.trim(),
      EvaluateTargetHealth: Boolean(rec.aliasTarget.evaluateTargetHealth),
    };
  } else {
    out.TTL = rec.ttl ?? 300;
    const isTxt = rec.type === "TXT" || rec.type === "SPF";
    out.ResourceRecords = rec.values
      .map((v) => v.trim())
      .filter(Boolean)
      .map((v) => ({ Value: isTxt ? ensureTxtQuoted(v) : v }));
  }

  if (rec.routingPolicy !== "SIMPLE" && rec.setIdentifier?.trim()) {
    out.SetIdentifier = rec.setIdentifier.trim();
  }
  if (rec.routingPolicy === "WEIGHTED" && typeof rec.weight === "number") {
    out.Weight = rec.weight;
  }
  if (rec.routingPolicy === "LATENCY" && rec.region?.trim()) {
    out.Region = rec.region.trim() as ResourceRecordSet["Region"];
  }
  if (rec.routingPolicy === "FAILOVER" && rec.failover) {
    out.Failover = rec.failover;
  }
  if (rec.routingPolicy === "MULTIVALUE") {
    out.MultiValueAnswer = true;
  }
  if (rec.healthCheckId?.trim()) {
    out.HealthCheckId = rec.healthCheckId.trim();
  }
  return out;
}

function toSdkRecordFromExisting(r: DnsRecordItem): ResourceRecordSet {
  const out: ResourceRecordSet = { Name: r.name, Type: r.type as RRType };
  if (r.isAlias && r.aliasTarget) {
    out.AliasTarget = {
      HostedZoneId: r.aliasTarget.hostedZoneId,
      DNSName: r.aliasTarget.dnsName,
      EvaluateTargetHealth: r.aliasTarget.evaluateTargetHealth,
    };
  } else {
    if (typeof r.ttl === "number") out.TTL = r.ttl;
    out.ResourceRecords = r.values.map((Value) => ({ Value }));
  }
  if (r.setIdentifier) out.SetIdentifier = r.setIdentifier;
  if (typeof r.weight === "number") out.Weight = r.weight;
  if (r.region) out.Region = r.region as ResourceRecordSet["Region"];
  if (r.failover) out.Failover = r.failover;
  if (r.multiValueAnswer) out.MultiValueAnswer = true;
  if (r.healthCheckId) out.HealthCheckId = r.healthCheckId;
  return out;
}

async function listAllZones(client: Route53Client): Promise<HostedZone[]> {
  const out: HostedZone[] = [];
  let marker: string | undefined;
  for (;;) {
    const res = await client.send(new ListHostedZonesCommand({ ...(marker ? { Marker: marker } : {}) }));
    out.push(...(res.HostedZones ?? []));
    if (!res.IsTruncated || !res.NextMarker) break;
    marker = res.NextMarker;
  }
  return out;
}

async function listAllRecords(client: Route53Client, zoneId: string): Promise<ResourceRecordSet[]> {
  const out: ResourceRecordSet[] = [];
  let startName: string | undefined;
  let startType: RRType | undefined;
  let startIdentifier: string | undefined;
  for (;;) {
    const res = await client.send(
      new ListResourceRecordSetsCommand({
        HostedZoneId: zoneId,
        ...(startName ? { StartRecordName: startName } : {}),
        ...(startType ? { StartRecordType: startType } : {}),
        ...(startIdentifier ? { StartRecordIdentifier: startIdentifier } : {}),
      }),
    );
    out.push(...(res.ResourceRecordSets ?? []));
    if (!res.IsTruncated || !res.NextRecordName) break;
    startName = res.NextRecordName;
    startType = res.NextRecordType;
    startIdentifier = res.NextRecordIdentifier;
  }
  return out;
}

async function readTags(client: Route53Client, type: "hostedzone" | "healthcheck", id: string): Promise<TagPair[]> {
  const res = await client
    .send(new ListTagsForResourceCommand({ ResourceType: type, ResourceId: id }))
    .catch(() => ({ ResourceTagSet: { Tags: [] } }));
  return (res.ResourceTagSet?.Tags ?? [])
    .filter((t) => Boolean(t.Key))
    .map((t) => ({ key: t.Key!, value: t.Value ?? "" }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

async function replaceTags(client: Route53Client, type: "hostedzone" | "healthcheck", id: string, tags: TagPair[]) {
  const current = await readTags(client, type, id);
  const nextKeys = new Set(tags.map((x) => x.key));
  const remove = current.map((x) => x.key).filter((k) => !nextKeys.has(k));
  if (!remove.length && !tags.length) return;
  await client.send(
    new ChangeTagsForResourceCommand({
      ResourceType: type,
      ResourceId: id,
      ...(remove.length ? { RemoveTagKeys: remove } : {}),
      ...(tags.length ? { AddTags: tags.map((x) => ({ Key: x.key, Value: x.value })) } : {}),
    }),
  );
}

// ---------- Hosted Zones ----------

export async function countHostedZones(t: Target): Promise<number> {
  const client = await r53(t);
  return (await listAllZones(client)).length;
}

export async function listHostedZones(t: Target): Promise<HostedZoneSummary[]> {
  const client = await r53(t);
  return (await listAllZones(client)).map(toZoneSummary).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getHostedZone(t: Target, rawId: string): Promise<HostedZoneDetails> {
  const id = cleanZoneId(rawId);
  const client = await r53(t);
  let zoneRes;
  try {
    zoneRes = await client.send(new GetHostedZoneCommand({ Id: id }));
  } catch (err) {
    if ((err as { name?: string }).name === "NoSuchHostedZone") {
      throw new HttpError(404, "NoSuchHostedZone", `Hosted zone '${id}' not found.`);
    }
    throw err;
  }
  const z = zoneRes.HostedZone;
  if (!z) throw new HttpError(404, "NoSuchHostedZone", `Hosted zone '${id}' not found.`);

  const summary = toZoneSummary(z);
  const [rawRecords, tags] = await Promise.all([
    listAllRecords(client, id).catch(() => []),
    readTags(client, "hostedzone", id),
  ]);

  return {
    ...summary,
    nameServers: zoneRes.DelegationSet?.NameServers ?? [],
    vpcs: (zoneRes.VPCs ?? [])
      .filter((v) => Boolean(v.VPCId))
      .map((v) => ({ vpcId: v.VPCId!, vpcRegion: v.VPCRegion ?? t.region })),
    records: rawRecords.map((r) => toRecordItem(r, summary.name)),
    tags,
  };
}

export async function createHostedZone(
  t: Target,
  input: {
    name: string;
    comment?: string;
    privateZone: boolean;
    vpcId?: string;
    vpcRegion?: string;
    tags: TagPair[];
  },
) {
  const client = await r53(t);
  const res = await client.send(
    new CreateHostedZoneCommand({
      Name: ensureTrailingDot(input.name),
      CallerReference: randomUUID(),
      HostedZoneConfig: {
        ...(input.comment ? { Comment: input.comment } : {}),
        PrivateZone: input.privateZone,
      },
      ...(input.privateZone && input.vpcId
        ? { VPC: { VPCId: input.vpcId, VPCRegion: (input.vpcRegion || t.region) as VPCRegion } }
        : {}),
    }),
  );
  const id = cleanZoneId(res.HostedZone?.Id ?? "");
  if (id && input.tags.length) {
    await client.send(
      new ChangeTagsForResourceCommand({
        ResourceType: "hostedzone",
        ResourceId: id,
        AddTags: input.tags.map((x) => ({ Key: x.key, Value: x.value })),
      }),
    );
  }
  return { id, name: res.HostedZone?.Name ?? ensureTrailingDot(input.name) };
}

export async function updateHostedZone(
  t: Target,
  input:
    | { id: string; kind: "comment"; comment: string }
    | { id: string; kind: "associate-vpc"; vpcId: string; vpcRegion: string }
    | { id: string; kind: "disassociate-vpc"; vpcId: string; vpcRegion: string }
    | { id: string; kind: "tags"; tags: TagPair[] },
) {
  const id = cleanZoneId(input.id);
  const client = await r53(t);
  if (input.kind === "comment") {
    await client.send(new UpdateHostedZoneCommentCommand({ Id: id, Comment: input.comment }));
    return;
  }
  if (input.kind === "associate-vpc") {
    await client.send(
      new AssociateVPCWithHostedZoneCommand({
        HostedZoneId: id,
        VPC: { VPCId: input.vpcId, VPCRegion: input.vpcRegion as VPCRegion },
      }),
    );
    return;
  }
  if (input.kind === "disassociate-vpc") {
    await client.send(
      new DisassociateVPCFromHostedZoneCommand({
        HostedZoneId: id,
        VPC: { VPCId: input.vpcId, VPCRegion: input.vpcRegion as VPCRegion },
      }),
    );
    return;
  }
  await replaceTags(client, "hostedzone", id, input.tags);
}

export async function deleteHostedZone(t: Target, input: { id: string; force?: boolean }) {
  const id = cleanZoneId(input.id);
  const client = await r53(t);

  if (input.force !== false) {
    const z = await client.send(new GetHostedZoneCommand({ Id: id })).catch(() => null);
    const zoneName = z?.HostedZone?.Name ?? "";
    if (zoneName) {
      const records = await listAllRecords(client, id).catch(() => []);
      const removable = records.filter((r) => !isDefaultApexRecord(r.Name ?? "", r.Type ?? "", zoneName));
      if (removable.length) {
        await client.send(
          new ChangeResourceRecordSetsCommand({
            HostedZoneId: id,
            ChangeBatch: {
              Comment: "Remove non-default records prior to deleting hosted zone",
              Changes: removable.map((ResourceRecordSet) => ({ Action: "DELETE", ResourceRecordSet })),
            },
          }),
        );
      }
    }
  }

  await client.send(new DeleteHostedZoneCommand({ Id: id }));
}

// ---------- DNS Records, Alias Targets & TestDNSAnswer ----------

export async function saveRecord(
  t: Target,
  input: { zoneId: string; zoneName: string; record: RecordPayloadInput; previous?: DnsRecordItem },
) {
  const id = cleanZoneId(input.zoneId);
  const client = await r53(t);
  const nextSdk = toSdkRecordSet(input.record, input.zoneName);
  const changes: Change[] = [];

  if (input.previous) {
    const prevSdk = toSdkRecordFromExisting(input.previous);
    const identityChanged =
      (prevSdk.Name ?? "").toLowerCase() !== (nextSdk.Name ?? "").toLowerCase() ||
      prevSdk.Type !== nextSdk.Type ||
      (prevSdk.SetIdentifier ?? "") !== (nextSdk.SetIdentifier ?? "");
    if (identityChanged) {
      changes.push({ Action: "DELETE", ResourceRecordSet: prevSdk });
    }
  }
  changes.push({ Action: "UPSERT", ResourceRecordSet: nextSdk });

  await client.send(
    new ChangeResourceRecordSetsCommand({
      HostedZoneId: id,
      ChangeBatch: { Changes: changes },
    }),
  );
}

export async function deleteRecords(
  t: Target,
  input: { zoneId: string; zoneName: string; records: DnsRecordItem[] },
) {
  const id = cleanZoneId(input.zoneId);
  const client = await r53(t);
  for (const r of input.records) {
    if (isDefaultApexRecord(r.name, r.type, input.zoneName)) {
      throw new HttpError(400, "ValidationException", `Cannot delete default zone apex ${r.type} record.`);
    }
  }
  await client.send(
    new ChangeResourceRecordSetsCommand({
      HostedZoneId: id,
      ChangeBatch: {
        Changes: input.records.map((r) => ({ Action: "DELETE", ResourceRecordSet: toSdkRecordFromExisting(r) })),
      },
    }),
  );
}

export async function listAliasTargets(t: Target): Promise<AliasTargetCandidate[]> {
  const [lbsRes, buckets, distributions] = await Promise.all([
    getClient("elbv2", t.port, t.region)
      .then((c) => c.send(new DescribeLoadBalancersCommand({})))
      .catch(() => ({ LoadBalancers: [] })),
    listBuckets(t).catch(() => []),
    listDistributions(t).catch(() => []),
  ]);

  const out: AliasTargetCandidate[] = [];
  for (const lb of lbsRes.LoadBalancers ?? []) {
    if (!lb.DNSName) continue;
    const isNlb = lb.Type === "network";
    out.push({
      kind: isNlb ? "nlb" : "alb",
      label: `${isNlb ? "NLB" : "ALB"}: ${lb.LoadBalancerName ?? lb.DNSName}`,
      dnsName: lb.DNSName,
      hostedZoneId: lb.CanonicalHostedZoneId || (isNlb ? "Z26RNL4JYFTOTI" : "Z35SXDOTRQ7X7K"),
      description: `${lb.DNSName} · ${lb.Scheme ?? ""}`,
    });
  }
  for (const d of distributions) {
    if (!d.domainName) continue;
    out.push({
      kind: "cloudfront",
      label: `CloudFront: ${d.comment || d.id}`,
      dnsName: d.domainName,
      hostedZoneId: CLOUDFRONT_HOSTED_ZONE_ID,
      description: d.aliases.length ? `${d.domainName} · ${d.aliases.join(", ")}` : d.domainName,
    });
  }
  for (const b of buckets) {
    out.push({
      kind: "s3",
      label: `S3 website: ${b.name}`,
      dnsName: `${b.name}.s3-website-${t.region}.amazonaws.com`,
      hostedZoneId: "Z3AQBSTGFYJSTF",
      description: `S3 static website endpoint`,
    });
  }
  return out;
}

export async function testDnsAnswer(
  t: Target,
  input: { zoneId: string; recordName: string; recordType: RecordType; resolverIp?: string },
): Promise<DnsTestAnswer> {
  const client = await r53(t);
  const res = await client.send(
    new TestDNSAnswerCommand({
      HostedZoneId: cleanZoneId(input.zoneId),
      RecordName: ensureTrailingDot(input.recordName),
      RecordType: input.recordType as RRType,
      ...(input.resolverIp?.trim() ? { ResolverIP: input.resolverIp.trim() } : {}),
    }),
  );
  return {
    nameserver: res.Nameserver ?? "",
    recordName: res.RecordName ?? input.recordName,
    recordType: res.RecordType ?? input.recordType,
    recordData: res.RecordData ?? [],
    responseCode: res.ResponseCode ?? "UNKNOWN",
    protocol: res.Protocol ?? "UDP",
  };
}

// ---------- Health Checks & CloudWatch Metrics ----------

function toObservation(o: HealthCheckObservation): HealthCheckObservationItem {
  const status = o.StatusReport?.Status ?? "Unknown";
  return {
    region: o.Region ?? "unknown",
    ipAddress: o.IPAddress ?? "",
    status,
    healthy: status.toLowerCase().startsWith("success"),
    checkedAt: iso(o.StatusReport?.CheckedTime),
  };
}

function toHealthCheckSummary(
  hc: HealthCheck,
  observations: HealthCheckObservationItem[],
  tags: TagPair[],
): HealthCheckSummary {
  const cfg = hc.HealthCheckConfig;
  const disabled = Boolean(cfg?.Disabled);
  const totalCheckers = observations.length;
  const healthyCheckers = observations.filter((o) => o.healthy).length;

  let overallStatus: HealthCheckSummary["overallStatus"] = "Unknown";
  if (disabled) {
    overallStatus = "Disabled";
  } else if (totalCheckers > 0) {
    const rawHealthy = healthyCheckers >= Math.ceil(totalCheckers * 0.18);
    const effective = cfg?.Inverted ? !rawHealthy : rawHealthy;
    overallStatus = effective ? "Healthy" : "Unhealthy";
  }

  const name = tags.find((x) => x.key === "Name")?.value || hc.Id || "";

  return {
    id: hc.Id ?? "",
    name,
    type: (cfg?.Type ?? "HTTP") as HealthCheckType,
    ipAddress: cfg?.IPAddress || undefined,
    fqdn: cfg?.FullyQualifiedDomainName || undefined,
    port: cfg?.Port ?? 80,
    resourcePath: cfg?.ResourcePath || undefined,
    searchString: cfg?.SearchString || undefined,
    requestInterval: cfg?.RequestInterval === 10 ? 10 : 30,
    failureThreshold: cfg?.FailureThreshold ?? 3,
    inverted: Boolean(cfg?.Inverted),
    disabled,
    overallStatus,
    healthyCheckers,
    totalCheckers,
    version: hc.HealthCheckVersion ?? 1,
  };
}

async function listAllHealthChecks(client: Route53Client): Promise<HealthCheck[]> {
  const out: HealthCheck[] = [];
  let marker: string | undefined;
  for (;;) {
    const res = await client.send(new ListHealthChecksCommand({ ...(marker ? { Marker: marker } : {}) }));
    out.push(...(res.HealthChecks ?? []));
    if (!res.IsTruncated || !res.NextMarker) break;
    marker = res.NextMarker;
  }
  return out;
}

export async function countHealthChecks(t: Target): Promise<number> {
  const client = await r53(t);
  return (await listAllHealthChecks(client)).length;
}

export async function listHealthChecks(t: Target): Promise<HealthCheckSummary[]> {
  const client = await r53(t);
  const raw = await listAllHealthChecks(client);
  const items = await Promise.all(
    raw.map(async (hc) => {
      const id = hc.Id ?? "";
      const [statusRes, tags] = await Promise.all([
        client.send(new GetHealthCheckStatusCommand({ HealthCheckId: id })).catch(() => ({ HealthCheckObservations: [] })),
        readTags(client, "healthcheck", id),
      ]);
      const obs = (statusRes.HealthCheckObservations ?? []).map(toObservation);
      return toHealthCheckSummary(hc, obs, tags);
    }),
  );
  return items.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getHealthCheck(t: Target, id: string): Promise<HealthCheckDetails> {
  const client = await r53(t);
  let hcRes;
  try {
    hcRes = await client.send(new GetHealthCheckCommand({ HealthCheckId: id }));
  } catch (err) {
    if ((err as { name?: string }).name === "NoSuchHealthCheck") {
      throw new HttpError(404, "NoSuchHealthCheck", `Health check '${id}' not found.`);
    }
    throw err;
  }
  const hc = hcRes.HealthCheck;
  if (!hc) throw new HttpError(404, "NoSuchHealthCheck", `Health check '${id}' not found.`);

  const [statusRes, tags] = await Promise.all([
    client.send(new GetHealthCheckStatusCommand({ HealthCheckId: id })).catch(() => ({ HealthCheckObservations: [] })),
    readTags(client, "healthcheck", id),
  ]);
  const observations = (statusRes.HealthCheckObservations ?? [])
    .map(toObservation)
    .sort((a, b) => a.region.localeCompare(b.region));

  return {
    ...toHealthCheckSummary(hc, observations, tags),
    observations,
    tags,
  };
}

export interface CreateHealthCheckInput {
  name?: string;
  type: HealthCheckType;
  ipAddress?: string;
  fqdn?: string;
  port: number;
  resourcePath?: string;
  searchString?: string;
  requestInterval: 10 | 30;
  failureThreshold: number;
  inverted: boolean;
  tags: TagPair[];
}

export async function createHealthCheck(t: Target, input: CreateHealthCheckInput) {
  const client = await r53(t);
  const isTcp = input.type === "TCP";
  const isStr = input.type === "HTTP_STR_MATCH" || input.type === "HTTPS_STR_MATCH";
  const res = await client.send(
    new CreateHealthCheckCommand({
      CallerReference: randomUUID(),
      HealthCheckConfig: {
        Type: input.type,
        Port: input.port,
        ...(input.ipAddress ? { IPAddress: input.ipAddress } : {}),
        ...(input.fqdn ? { FullyQualifiedDomainName: input.fqdn } : {}),
        ...(!isTcp && input.resourcePath ? { ResourcePath: input.resourcePath } : {}),
        ...(isStr && input.searchString ? { SearchString: input.searchString } : {}),
        RequestInterval: input.requestInterval,
        FailureThreshold: input.failureThreshold,
        Inverted: input.inverted,
      },
    }),
  );

  const id = res.HealthCheck?.Id ?? "";
  const allTags = [
    ...(input.name?.trim() ? [{ key: "Name", value: input.name.trim() }] : []),
    ...input.tags.filter((x) => x.key !== "Name"),
  ];
  if (id && allTags.length) {
    await client.send(
      new ChangeTagsForResourceCommand({
        ResourceType: "healthcheck",
        ResourceId: id,
        AddTags: allTags.map((x) => ({ Key: x.key, Value: x.value })),
      }),
    );
  }
  return { id };
}

export async function updateHealthCheck(
  t: Target,
  input:
    | {
        id: string;
        kind: "config";
        name?: string;
        port?: number;
        resourcePath?: string;
        searchString?: string;
        failureThreshold?: number;
        inverted?: boolean;
        disabled?: boolean;
      }
    | { id: string; kind: "tags"; tags: TagPair[] },
) {
  const client = await r53(t);
  if (input.kind === "tags") {
    await replaceTags(client, "healthcheck", input.id, input.tags);
    return;
  }

  await client.send(
    new UpdateHealthCheckCommand({
      HealthCheckId: input.id,
      ...(typeof input.port === "number" ? { Port: input.port } : {}),
      ...(input.resourcePath !== undefined ? { ResourcePath: input.resourcePath } : {}),
      ...(input.searchString !== undefined ? { SearchString: input.searchString } : {}),
      ...(typeof input.failureThreshold === "number" ? { FailureThreshold: input.failureThreshold } : {}),
      ...(typeof input.inverted === "boolean" ? { Inverted: input.inverted } : {}),
      ...(typeof input.disabled === "boolean" ? { Disabled: input.disabled } : {}),
    }),
  );

  if (input.name !== undefined) {
    const trimmed = input.name.trim();
    if (trimmed) {
      await client.send(
        new ChangeTagsForResourceCommand({
          ResourceType: "healthcheck",
          ResourceId: input.id,
          AddTags: [{ Key: "Name", Value: trimmed }],
        }),
      );
    }
  }
}

export async function deleteHealthCheck(t: Target, id: string) {
  const client = await r53(t);
  await client.send(new DeleteHealthCheckCommand({ HealthCheckId: id }));
}

export async function getHealthCheckMetrics(t: Target, input: { id: string; hours: number }) {
  const cw = await getClient("cloudwatch", t.port, t.region);
  const end = new Date();
  const start = new Date(end.getTime() - input.hours * 3600_000);
  const period = input.hours <= 3 ? 60 : input.hours <= 24 ? 300 : 3600;
  const queries: MetricDataQuery[] = [
    {
      Id: "status",
      MetricStat: {
        Metric: {
          Namespace: "AWS/Route53",
          MetricName: "HealthCheckStatus",
          Dimensions: [{ Name: "HealthCheckId", Value: input.id }],
        },
        Period: period,
        Stat: "Minimum",
      },
    },
  ];
  const res = await cw
    .send(new GetMetricDataCommand({ StartTime: start, EndTime: end, MetricDataQueries: queries }))
    .catch(() => ({ MetricDataResults: [] }));

  const r = res.MetricDataResults?.find((x) => x.Id === "status");
  const points = (r?.Timestamps ?? [])
    .map((ts, i) => ({ x: ts.toISOString(), y: r!.Values![i] }))
    .sort((a, b) => a.x.localeCompare(b.x));
  const series: MetricSeries[] = points.length ? [{ id: "status", label: "HealthCheckStatus (1=healthy, 0=unhealthy)", points }] : [];
  return { status: series };
}
