import "server-only";
import http from "node:http";
import { randomUUID } from "node:crypto";
import {
  CreateDistributionCommand,
  CreateDistributionWithTagsCommand,
  CreateFunctionCommand,
  CreateInvalidationCommand,
  CreateOriginAccessControlCommand,
  DeleteDistributionCommand,
  DeleteFunctionCommand,
  DeleteOriginAccessControlCommand,
  DescribeFunctionCommand,
  GetDistributionCommand,
  GetDistributionConfigCommand,
  GetFunctionCommand,
  GetInvalidationCommand,
  GetOriginAccessControlCommand,
  ListCachePoliciesCommand,
  ListDistributionsCommand,
  ListFunctionsCommand,
  ListInvalidationsCommand,
  ListOriginAccessControlsCommand,
  ListTagsForResourceCommand,
  PublishFunctionCommand,
  TagResourceCommand,
  TestFunctionCommand,
  UntagResourceCommand,
  UpdateDistributionCommand,
  UpdateFunctionCommand,
  type AllowedMethods,
  type CacheBehavior,
  type CloudFrontClient,
  type CustomErrorResponse,
  type DefaultCacheBehavior,
  type DistributionConfig,
  type DistributionSummary,
  type EventType,
  type FunctionAssociation,
  type FunctionStage,
  type Method,
  type Origin,
  type OriginAccessControlOriginTypes,
  type OriginAccessControlSigningBehaviors,
  type OriginProtocolPolicy,
  type PriceClass,
  type Tag,
  type ViewerProtocolPolicy,
} from "@aws-sdk/client-cloudfront";
import { GetMetricDataCommand } from "@aws-sdk/client-cloudwatch";
import { GetBucketPolicyCommand, PutBucketPolicyCommand } from "@aws-sdk/client-s3";
import {
  buildOacBucketPolicyStatement,
  MANAGED_CACHE_POLICIES,
  parseHostAndPort,
  parseS3BucketFromOriginDomain,
  type CacheBehaviorItem,
  type CachePolicyOption,
  type CloudFrontFunctionItem,
  type CloudFrontFunctionTestResult,
  type CloudFrontMetricSeries,
  type CustomErrorResponseItem,
  type DistributionDetails,
  type DistributionOriginItem,
  type DistributionSummaryItem,
  type EdgeTestResult,
  type FunctionAssociationItem,
  type InvalidationItem,
  type OriginAccessControlItem,
  type OriginKind,
  type TagPair,
} from "@/lib/cloudfront";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";

type Target = { port: number; region: string };

const cf = (t: Target) => getClient("cloudfront", t.port, t.region);
const iso = (d?: Date) => (d ? d.toISOString() : undefined);

// ---------- Mappers ----------

function toSummary(d: DistributionSummary): DistributionSummaryItem {
  const origins = d.Origins?.Items ?? [];
  return {
    id: d.Id ?? "",
    arn: d.ARN ?? "",
    domainName: d.DomainName ?? "",
    status: d.Status ?? "Deployed",
    enabled: Boolean(d.Enabled),
    comment: d.Comment ?? "",
    aliases: d.Aliases?.Items ?? [],
    originsCount: origins.length,
    primaryOriginDomain: origins[0]?.DomainName ?? "",
    priceClass: d.PriceClass ?? "PriceClass_All",
    httpVersion: d.HttpVersion ?? "http2",
    lastModifiedTime: iso(d.LastModifiedTime),
  };
}

function toOriginItem(o: Origin): DistributionOriginItem {
  const domain = o.DomainName ?? "";
  const s3Bucket = parseS3BucketFromOriginDomain(domain);
  const kind: OriginKind = s3Bucket || o.S3OriginConfig ? "s3" : domain === "127.0.0.1" ? "alb" : "custom";
  return {
    id: o.Id ?? "",
    domainName: domain,
    originPath: o.OriginPath ?? "",
    kind,
    s3BucketName: s3Bucket ?? undefined,
    originAccessControlId: o.OriginAccessControlId || undefined,
    httpPort: o.CustomOriginConfig?.HTTPPort,
    httpsPort: o.CustomOriginConfig?.HTTPSPort,
    protocolPolicy: o.CustomOriginConfig?.OriginProtocolPolicy as DistributionOriginItem["protocolPolicy"],
  };
}

function allowedMethodsKind(m?: AllowedMethods): CacheBehaviorItem["allowedMethods"] {
  const items = new Set(m?.Items ?? []);
  if (items.has("POST") || items.has("PUT") || items.has("DELETE")) return "ALL";
  if (items.has("OPTIONS")) return "GET_HEAD_OPTIONS";
  return "GET_HEAD";
}

function toSdkAllowedMethods(kind: CacheBehaviorItem["allowedMethods"]): AllowedMethods {
  if (kind === "ALL") {
    const items: Method[] = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"];
    return {
      Quantity: items.length,
      Items: items,
      CachedMethods: { Quantity: 2, Items: ["GET", "HEAD"] },
    };
  }
  if (kind === "GET_HEAD_OPTIONS") {
    const items: Method[] = ["GET", "HEAD", "OPTIONS"];
    return {
      Quantity: items.length,
      Items: items,
      CachedMethods: { Quantity: 2, Items: ["GET", "HEAD"] },
    };
  }
  return {
    Quantity: 2,
    Items: ["GET", "HEAD"],
    CachedMethods: { Quantity: 2, Items: ["GET", "HEAD"] },
  };
}

function toFuncAssoc(items?: FunctionAssociation[]): FunctionAssociationItem[] {
  return (items ?? [])
    .filter((a) => Boolean(a.FunctionARN) && (a.EventType === "viewer-request" || a.EventType === "viewer-response"))
    .map((a) => ({
      eventType: a.EventType as "viewer-request" | "viewer-response",
      functionArn: a.FunctionARN!,
    }));
}

function toSdkFuncAssoc(items?: FunctionAssociationItem[]) {
  const valid = (items ?? []).filter((x) => Boolean(x.functionArn));
  return {
    Quantity: valid.length,
    ...(valid.length
      ? {
          Items: valid.map((x) => ({
            EventType: x.eventType as EventType,
            FunctionARN: x.functionArn,
          })),
        }
      : {}),
  };
}

function toBehaviorItem(b: CacheBehavior): CacheBehaviorItem {
  return {
    pathPattern: b.PathPattern ?? "*",
    targetOriginId: b.TargetOriginId ?? "",
    viewerProtocolPolicy: b.ViewerProtocolPolicy ?? "allow-all",
    allowedMethods: allowedMethodsKind(b.AllowedMethods),
    cachePolicyId: b.CachePolicyId || undefined,
    compress: Boolean(b.Compress),
    functionAssociations: toFuncAssoc(b.FunctionAssociations?.Items),
  };
}

function toDefaultBehavior(b?: DefaultCacheBehavior): Omit<CacheBehaviorItem, "pathPattern"> {
  return {
    targetOriginId: b?.TargetOriginId ?? "",
    viewerProtocolPolicy: b?.ViewerProtocolPolicy ?? "allow-all",
    allowedMethods: allowedMethodsKind(b?.AllowedMethods),
    cachePolicyId: b?.CachePolicyId || undefined,
    compress: Boolean(b?.Compress),
    functionAssociations: toFuncAssoc(b?.FunctionAssociations?.Items),
  };
}

async function readTags(client: CloudFrontClient, arn: string): Promise<TagPair[]> {
  if (!arn) return [];
  try {
    const res = await client.send(new ListTagsForResourceCommand({ Resource: arn }));
    return (res.Tags?.Items ?? [])
      .filter((x) => Boolean(x.Key))
      .map((x) => ({ key: x.Key!, value: x.Value ?? "" }))
      .sort((a, b) => a.key.localeCompare(b.key));
  } catch {
    return [];
  }
}

async function replaceTags(client: CloudFrontClient, arn: string, tags: TagPair[]) {
  const current = await readTags(client, arn);
  const nextKeys = new Set(tags.map((x) => x.key));
  const remove = current.map((x) => x.key).filter((k) => !nextKeys.has(k));
  if (remove.length) {
    await client.send(new UntagResourceCommand({ Resource: arn, TagKeys: { Items: remove } }));
  }
  if (tags.length) {
    const sdkTags: Tag[] = tags.map((x) => ({ Key: x.key, Value: x.value }));
    await client.send(new TagResourceCommand({ Resource: arn, Tags: { Items: sdkTags } }));
  }
}

// ---------- Origin Access Controls & S3 OAC Policy ----------

export async function listOriginAccessControls(t: Target): Promise<OriginAccessControlItem[]> {
  const client = await cf(t);
  const res = await client.send(new ListOriginAccessControlsCommand({})).catch(() => null);
  return (res?.OriginAccessControlList?.Items ?? [])
    .map((x) => ({
      id: x.Id ?? "",
      name: x.Name ?? "",
      description: x.Description ?? "",
      originType: x.OriginAccessControlOriginType ?? "s3",
      signingProtocol: x.SigningProtocol ?? "sigv4",
      signingBehavior: x.SigningBehavior ?? "always",
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createOriginAccessControl(
  t: Target,
  input: {
    name: string;
    description?: string;
    originType?: OriginAccessControlOriginTypes;
    signingBehavior?: OriginAccessControlSigningBehaviors;
  },
): Promise<OriginAccessControlItem> {
  const client = await cf(t);
  const res = await client.send(
    new CreateOriginAccessControlCommand({
      OriginAccessControlConfig: {
        Name: input.name.trim(),
        Description: input.description?.trim() ?? "",
        SigningProtocol: "sigv4",
        SigningBehavior: input.signingBehavior ?? "always",
        OriginAccessControlOriginType: input.originType ?? "s3",
      },
    }),
  );
  const oac = res.OriginAccessControl;
  return {
    id: oac?.Id ?? "",
    name: oac?.OriginAccessControlConfig?.Name ?? input.name.trim(),
    description: oac?.OriginAccessControlConfig?.Description ?? "",
    originType: oac?.OriginAccessControlConfig?.OriginAccessControlOriginType ?? "s3",
    signingProtocol: oac?.OriginAccessControlConfig?.SigningProtocol ?? "sigv4",
    signingBehavior: oac?.OriginAccessControlConfig?.SigningBehavior ?? "always",
    eTag: res.ETag,
  };
}

export async function deleteOriginAccessControl(t: Target, id: string) {
  const client = await cf(t);
  const cur = await client.send(new GetOriginAccessControlCommand({ Id: id }));
  await client.send(new DeleteOriginAccessControlCommand({ Id: id, IfMatch: cur.ETag }));
}

/**
 * Merges the CloudFront OAC `s3:GetObject` statement for `distributionArn` into `bucketName`'s
 * bucket policy, preserving any existing statements on the bucket.
 */
export async function applyOacBucketPolicy(t: Target, bucketName: string, distributionArn: string) {
  const s3 = await getClient("s3", t.port, t.region);
  const stmt = buildOacBucketPolicyStatement(bucketName, distributionArn);
  let doc: { Version: string; Statement: Record<string, unknown>[] } = {
    Version: "2012-10-17",
    Statement: [],
  };
  try {
    const existing = await s3.send(new GetBucketPolicyCommand({ Bucket: bucketName }));
    if (existing.Policy) {
      const parsed = JSON.parse(existing.Policy) as { Version?: string; Statement?: unknown };
      const stmts = Array.isArray(parsed.Statement)
        ? (parsed.Statement as Record<string, unknown>[])
        : parsed.Statement
          ? [parsed.Statement as Record<string, unknown>]
          : [];
      doc = { Version: parsed.Version ?? "2012-10-17", Statement: stmts };
    }
  } catch {
    // NoSuchBucketPolicy — start fresh
  }

  const already = doc.Statement.findIndex((s) => {
    const cond = s.Condition as { StringEquals?: { "AWS:SourceArn"?: string } } | undefined;
    return s.Sid === stmt.Sid && cond?.StringEquals?.["AWS:SourceArn"] === distributionArn;
  });
  if (already >= 0) doc.Statement[already] = stmt;
  else doc.Statement.push(stmt);

  await s3.send(new PutBucketPolicyCommand({ Bucket: bucketName, Policy: JSON.stringify(doc) }));
}

// ---------- Cache Policies ----------

export async function listCachePolicies(t: Target): Promise<CachePolicyOption[]> {
  const client = await cf(t);
  const res = await client.send(new ListCachePoliciesCommand({})).catch(() => null);
  const items: CachePolicyOption[] = (res?.CachePolicyList?.Items ?? [])
    .filter((x) => Boolean(x.CachePolicy?.Id))
    .map((x) => ({
      id: x.CachePolicy!.Id!,
      name: x.CachePolicy!.CachePolicyConfig?.Name ?? x.CachePolicy!.Id!,
      type: x.Type === "custom" ? "custom" : "managed",
      comment: x.CachePolicy!.CachePolicyConfig?.Comment,
    }));
  if (items.length) return items;
  return [
    { id: MANAGED_CACHE_POLICIES.CachingOptimized, name: "Managed-CachingOptimized", type: "managed" },
    { id: MANAGED_CACHE_POLICIES.CachingDisabled, name: "Managed-CachingDisabled", type: "managed" },
    {
      id: MANAGED_CACHE_POLICIES.CachingOptimizedForUncompressedObjects,
      name: "Managed-CachingOptimizedForUncompressedObjects",
      type: "managed",
    },
  ];
}

// ---------- Distributions ----------

async function listAllDistributionSummaries(client: CloudFrontClient): Promise<DistributionSummary[]> {
  const out: DistributionSummary[] = [];
  let marker: string | undefined;
  for (;;) {
    const res = await client.send(new ListDistributionsCommand({ ...(marker ? { Marker: marker } : {}) }));
    out.push(...(res.DistributionList?.Items ?? []));
    if (!res.DistributionList?.IsTruncated || !res.DistributionList.NextMarker) break;
    marker = res.DistributionList.NextMarker;
  }
  return out;
}

export async function countDistributions(t: Target): Promise<number> {
  return (await listAllDistributionSummaries(await cf(t))).length;
}

export async function listDistributions(t: Target): Promise<DistributionSummaryItem[]> {
  const items = await listAllDistributionSummaries(await cf(t));
  return items.map(toSummary).sort((a, b) => a.id.localeCompare(b.id));
}

export async function getDistribution(t: Target, id: string): Promise<DistributionDetails> {
  const client = await cf(t);
  let res;
  try {
    res = await client.send(new GetDistributionCommand({ Id: id }));
  } catch (err) {
    if ((err as { name?: string }).name === "NoSuchDistribution") {
      throw new HttpError(404, "NoSuchDistribution", `Distribution '${id}' not found.`);
    }
    throw err;
  }
  const d = res.Distribution;
  const cfg = d?.DistributionConfig;
  if (!d || !cfg) throw new HttpError(404, "NoSuchDistribution", `Distribution '${id}' not found.`);

  const arn = d.ARN ?? "";
  const [invRes, tags] = await Promise.all([
    client.send(new ListInvalidationsCommand({ DistributionId: id })).catch(() => null),
    readTags(client, arn),
  ]);

  const rawInvs = invRes?.InvalidationList?.Items ?? [];
  const invalidations: InvalidationItem[] = await Promise.all(
    rawInvs.slice(0, 20).map(async (inv) => {
      const invId = inv.Id ?? "";
      const detail = invId
        ? await client.send(new GetInvalidationCommand({ DistributionId: id, Id: invId })).catch(() => null)
        : null;
      return {
        id: invId,
        status: inv.Status ?? "Completed",
        createTime: iso(inv.CreateTime),
        paths: detail?.Invalidation?.InvalidationBatch?.Paths?.Items ?? [],
      };
    }),
  );

  const origins = (cfg.Origins?.Items ?? []).map(toOriginItem);
  return {
    id: d.Id ?? id,
    arn,
    domainName: d.DomainName ?? "",
    status: d.Status ?? "Deployed",
    enabled: Boolean(cfg.Enabled),
    comment: cfg.Comment ?? "",
    aliases: cfg.Aliases?.Items ?? [],
    originsCount: origins.length,
    primaryOriginDomain: origins[0]?.domainName ?? "",
    priceClass: cfg.PriceClass ?? "PriceClass_All",
    httpVersion: cfg.HttpVersion ?? "http2",
    lastModifiedTime: iso(d.LastModifiedTime),
    eTag: res.ETag ?? "",
    defaultRootObject: cfg.DefaultRootObject ?? "",
    origins,
    defaultCacheBehavior: toDefaultBehavior(cfg.DefaultCacheBehavior),
    cacheBehaviors: (cfg.CacheBehaviors?.Items ?? []).map(toBehaviorItem),
    customErrorResponses: (cfg.CustomErrorResponses?.Items ?? []).map((e) => ({
      errorCode: e.ErrorCode ?? 404,
      responsePagePath: e.ResponsePagePath,
      responseCode: e.ResponseCode,
      errorCachingMinTtl: e.ErrorCachingMinTTL,
    })),
    acmCertificateArn: cfg.ViewerCertificate?.ACMCertificateArn || undefined,
    minimumProtocolVersion: cfg.ViewerCertificate?.MinimumProtocolVersion,
    invalidations,
    tags,
  };
}

function buildOriginSdk(
  t: Target,
  origin: {
    id?: string;
    kind: OriginKind;
    s3Bucket?: string;
    albDnsName?: string;
    customDomain?: string;
    originPath?: string;
    httpPort?: number;
    httpsPort?: number;
    protocolPolicy?: "http-only" | "https-only" | "match-viewer";
    originAccessControlId?: string;
  },
): { sdkOrigin: Origin; s3Bucket?: string } {
  const originPath = origin.originPath?.trim()
    ? origin.originPath.trim().startsWith("/")
      ? origin.originPath.trim().replace(/\/+$/, "")
      : `/${origin.originPath.trim().replace(/\/+$/, "")}`
    : "";

  if (origin.kind === "s3") {
    const bucket = origin.s3Bucket?.trim() ?? "";
    const domain = `${bucket}.s3.${t.region}.amazonaws.com`;
    return {
      s3Bucket: bucket,
      sdkOrigin: {
        Id: origin.id?.trim() || `s3-${bucket}`,
        DomainName: domain,
        OriginPath: originPath,
        ...(origin.originAccessControlId ? { OriginAccessControlId: origin.originAccessControlId } : {}),
        S3OriginConfig: { OriginAccessIdentity: "" },
      },
    };
  }

  if (origin.kind === "alb") {
    const { host, port } = parseHostAndPort(origin.albDnsName ?? "", 80);
    return {
      sdkOrigin: {
        Id: origin.id?.trim() || `alb-${port}`,
        DomainName: host,
        OriginPath: originPath,
        CustomOriginConfig: {
          HTTPPort: port,
          HTTPSPort: 443,
          OriginProtocolPolicy: "http-only",
          OriginSslProtocols: { Quantity: 1, Items: ["TLSv1.2"] },
        },
      },
    };
  }

  const { host, port } = parseHostAndPort(origin.customDomain ?? "", origin.httpPort ?? 80);
  const policy: OriginProtocolPolicy = origin.protocolPolicy ?? "http-only";
  return {
    sdkOrigin: {
      Id: origin.id?.trim() || `custom-${host}`,
      DomainName: host,
      OriginPath: originPath,
      CustomOriginConfig: {
        HTTPPort: port,
        HTTPSPort: origin.httpsPort ?? 443,
        OriginProtocolPolicy: policy,
        OriginSslProtocols: { Quantity: 1, Items: ["TLSv1.2"] },
      },
    },
  };
}

export interface CreateDistributionInput {
  origin: {
    id?: string;
    kind: OriginKind;
    s3Bucket?: string;
    albDnsName?: string;
    customDomain?: string;
    originPath?: string;
    httpPort?: number;
    httpsPort?: number;
    protocolPolicy?: "http-only" | "https-only" | "match-viewer";
    useOac?: boolean;
    originAccessControlId?: string;
    applyBucketPolicy?: boolean;
  };
  defaultRootObject?: string;
  viewerProtocolPolicy: "allow-all" | "redirect-to-https" | "https-only";
  allowedMethods: "GET_HEAD" | "GET_HEAD_OPTIONS" | "ALL";
  cachePolicyId?: string;
  compress: boolean;
  functionAssociations: FunctionAssociationItem[];
  customErrorResponses: CustomErrorResponseItem[];
  priceClass: "PriceClass_All" | "PriceClass_200" | "PriceClass_100";
  aliases: string[];
  acmCertificateArn?: string;
  comment?: string;
  enabled: boolean;
  tags: TagPair[];
}

export async function createDistribution(
  t: Target,
  input: CreateDistributionInput,
): Promise<{ id: string; arn: string; domainName: string }> {
  const client = await cf(t);

  let oacId = input.origin.originAccessControlId?.trim() || undefined;
  if (input.origin.kind === "s3" && input.origin.useOac && !oacId) {
    const oac = await createOriginAccessControl(t, {
      name: `oac-${(input.origin.s3Bucket ?? "s3").slice(0, 42)}-${randomUUID().slice(0, 6)}`,
      description: `Origin Access Control for S3 bucket ${input.origin.s3Bucket ?? ""}`,
      originType: "s3",
      signingBehavior: "always",
    });
    oacId = oac.id;
  }

  const { sdkOrigin, s3Bucket } = buildOriginSdk(t, {
    ...input.origin,
    originAccessControlId: oacId,
  });

  const aliases = input.aliases.map((a) => a.trim()).filter(Boolean);
  const customErrors: CustomErrorResponse[] = input.customErrorResponses.map((e) => ({
    ErrorCode: e.errorCode,
    ResponsePagePath: e.responsePagePath || undefined,
    ResponseCode: e.responseCode || undefined,
    ErrorCachingMinTTL: e.errorCachingMinTtl ?? 10,
  }));

  const config: DistributionConfig = {
    CallerReference: randomUUID(),
    Comment: input.comment?.trim() ?? "",
    Enabled: input.enabled,
    DefaultRootObject: input.defaultRootObject?.trim() ?? "",
    PriceClass: input.priceClass as PriceClass,
    Aliases: {
      Quantity: aliases.length,
      ...(aliases.length ? { Items: aliases } : {}),
    },
    Origins: {
      Quantity: 1,
      Items: [sdkOrigin],
    },
    DefaultCacheBehavior: {
      TargetOriginId: sdkOrigin.Id!,
      ViewerProtocolPolicy: input.viewerProtocolPolicy as ViewerProtocolPolicy,
      AllowedMethods: toSdkAllowedMethods(input.allowedMethods),
      Compress: input.compress,
      CachePolicyId: input.cachePolicyId || MANAGED_CACHE_POLICIES.CachingOptimized,
      FunctionAssociations: toSdkFuncAssoc(input.functionAssociations),
    },
    CustomErrorResponses: {
      Quantity: customErrors.length,
      ...(customErrors.length ? { Items: customErrors } : {}),
    },
    ...(input.acmCertificateArn?.trim()
      ? {
          ViewerCertificate: {
            ACMCertificateArn: input.acmCertificateArn.trim(),
            SSLSupportMethod: "sni-only",
            MinimumProtocolVersion: "TLSv1.2_2021",
          },
        }
      : {
          ViewerCertificate: {
            CloudFrontDefaultCertificate: true,
          },
        }),
  };

  const res = input.tags.length
    ? await client.send(
        new CreateDistributionWithTagsCommand({
          DistributionConfigWithTags: {
            DistributionConfig: config,
            Tags: { Items: input.tags.map((x) => ({ Key: x.key, Value: x.value })) },
          },
        }),
      )
    : await client.send(new CreateDistributionCommand({ DistributionConfig: config }));

  const dist = res.Distribution;
  const id = dist?.Id ?? "";
  const arn = dist?.ARN ?? "";
  const domainName = dist?.DomainName ?? "";

  if (s3Bucket && oacId && input.origin.applyBucketPolicy !== false && arn) {
    await applyOacBucketPolicy(t, s3Bucket, arn);
  }

  return { id, arn, domainName };
}

export type UpdateDistributionInput =
  | { id: string; kind: "toggle-enabled"; enabled: boolean }
  | {
      id: string;
      kind: "general";
      comment: string;
      defaultRootObject: string;
      priceClass: "PriceClass_All" | "PriceClass_200" | "PriceClass_100";
      aliases: string[];
      acmCertificateArn?: string;
    }
  | {
      id: string;
      kind: "add-origin";
      origin: {
        id?: string;
        kind: OriginKind;
        s3Bucket?: string;
        albDnsName?: string;
        customDomain?: string;
        originPath?: string;
        httpPort?: number;
        httpsPort?: number;
        protocolPolicy?: "http-only" | "https-only" | "match-viewer";
        originAccessControlId?: string;
        applyBucketPolicy?: boolean;
      };
    }
  | { id: string; kind: "remove-origin"; originId: string }
  | {
      id: string;
      kind: "save-default-behavior";
      behavior: Omit<CacheBehaviorItem, "pathPattern">;
    }
  | {
      id: string;
      kind: "save-behaviors";
      behaviors: CacheBehaviorItem[];
    }
  | {
      id: string;
      kind: "save-error-pages";
      errorPages: CustomErrorResponseItem[];
    }
  | { id: string; kind: "apply-oac-policy"; bucketName: string }
  | { id: string; kind: "tags"; tags: TagPair[] };

export async function updateDistribution(t: Target, input: UpdateDistributionInput) {
  const client = await cf(t);

  if (input.kind === "tags") {
    const d = await client.send(new GetDistributionCommand({ Id: input.id }));
    if (d.Distribution?.ARN) await replaceTags(client, d.Distribution.ARN, input.tags);
    return;
  }

  if (input.kind === "apply-oac-policy") {
    const d = await client.send(new GetDistributionCommand({ Id: input.id }));
    const arn = d.Distribution?.ARN;
    if (!arn) throw new HttpError(404, "NoSuchDistribution", `Distribution '${input.id}' not found.`);
    await applyOacBucketPolicy(t, input.bucketName, arn);
    return;
  }

  const cfgRes = await client.send(new GetDistributionConfigCommand({ Id: input.id }));
  const cfg = cfgRes.DistributionConfig;
  const eTag = cfgRes.ETag;
  if (!cfg || !eTag) throw new HttpError(404, "NoSuchDistribution", `Distribution '${input.id}' not found.`);

  if (input.kind === "toggle-enabled") {
    cfg.Enabled = input.enabled;
  } else if (input.kind === "general") {
    cfg.Comment = input.comment;
    cfg.DefaultRootObject = input.defaultRootObject;
    cfg.PriceClass = input.priceClass as PriceClass;
    const aliases = input.aliases.map((a) => a.trim()).filter(Boolean);
    cfg.Aliases = { Quantity: aliases.length, ...(aliases.length ? { Items: aliases } : {}) };
    cfg.ViewerCertificate = input.acmCertificateArn?.trim()
      ? {
          ACMCertificateArn: input.acmCertificateArn.trim(),
          SSLSupportMethod: "sni-only",
          MinimumProtocolVersion: "TLSv1.2_2021",
        }
      : { CloudFrontDefaultCertificate: true };
  } else if (input.kind === "add-origin") {
    const { sdkOrigin, s3Bucket } = buildOriginSdk(t, input.origin);
    const items = [...(cfg.Origins?.Items ?? []), sdkOrigin];
    cfg.Origins = { Quantity: items.length, Items: items };
    const updated = await client.send(
      new UpdateDistributionCommand({ Id: input.id, IfMatch: eTag, DistributionConfig: cfg }),
    );
    if (s3Bucket && input.origin.originAccessControlId && input.origin.applyBucketPolicy !== false && updated.Distribution?.ARN) {
      await applyOacBucketPolicy(t, s3Bucket, updated.Distribution.ARN);
    }
    return;
  } else if (input.kind === "remove-origin") {
    const items = (cfg.Origins?.Items ?? []).filter((o) => o.Id !== input.originId);
    if (!items.length) throw new HttpError(400, "ValidationException", "A distribution must have at least one origin.");
    cfg.Origins = { Quantity: items.length, Items: items };
  } else if (input.kind === "save-default-behavior") {
    const b = input.behavior;
    cfg.DefaultCacheBehavior = {
      ...cfg.DefaultCacheBehavior,
      TargetOriginId: b.targetOriginId,
      ViewerProtocolPolicy: b.viewerProtocolPolicy as ViewerProtocolPolicy,
      AllowedMethods: toSdkAllowedMethods(b.allowedMethods),
      Compress: b.compress,
      CachePolicyId: b.cachePolicyId || MANAGED_CACHE_POLICIES.CachingOptimized,
      ForwardedValues: undefined,
      MinTTL: undefined,
      DefaultTTL: undefined,
      MaxTTL: undefined,
      FunctionAssociations: toSdkFuncAssoc(b.functionAssociations),
    };
  } else if (input.kind === "save-behaviors") {
    const items: CacheBehavior[] = input.behaviors.map((b) => ({
      PathPattern: b.pathPattern,
      TargetOriginId: b.targetOriginId,
      ViewerProtocolPolicy: b.viewerProtocolPolicy as ViewerProtocolPolicy,
      AllowedMethods: toSdkAllowedMethods(b.allowedMethods),
      Compress: b.compress,
      CachePolicyId: b.cachePolicyId || MANAGED_CACHE_POLICIES.CachingOptimized,
      FunctionAssociations: toSdkFuncAssoc(b.functionAssociations),
    }));
    cfg.CacheBehaviors = { Quantity: items.length, ...(items.length ? { Items: items } : {}) };
  } else if (input.kind === "save-error-pages") {
    const items: CustomErrorResponse[] = input.errorPages.map((e) => ({
      ErrorCode: e.errorCode,
      ResponsePagePath: e.responsePagePath || undefined,
      ResponseCode: e.responseCode || undefined,
      ErrorCachingMinTTL: e.errorCachingMinTtl ?? 10,
    }));
    cfg.CustomErrorResponses = { Quantity: items.length, ...(items.length ? { Items: items } : {}) };
  }

  await client.send(new UpdateDistributionCommand({ Id: input.id, IfMatch: eTag, DistributionConfig: cfg }));
}

export async function deleteDistribution(t: Target, input: { id: string; forceDisable?: boolean }) {
  const client = await cf(t);
  const cfgRes = await client.send(new GetDistributionConfigCommand({ Id: input.id }));
  const cfg = cfgRes.DistributionConfig;
  let eTag = cfgRes.ETag;
  if (!cfg || !eTag) throw new HttpError(404, "NoSuchDistribution", `Distribution '${input.id}' not found.`);

  if (cfg.Enabled && input.forceDisable !== false) {
    cfg.Enabled = false;
    const upd = await client.send(
      new UpdateDistributionCommand({ Id: input.id, IfMatch: eTag, DistributionConfig: cfg }),
    );
    eTag = upd.ETag ?? eTag;

    const deadline = Date.now() + 6000;
    while (Date.now() < deadline) {
      const check = await client.send(new GetDistributionCommand({ Id: input.id })).catch(() => null);
      if (check?.ETag) eTag = check.ETag;
      if (check?.Distribution?.Status === "Deployed") break;
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  await client.send(new DeleteDistributionCommand({ Id: input.id, IfMatch: eTag }));
}

export async function createInvalidation(
  t: Target,
  distributionId: string,
  paths: string[],
): Promise<InvalidationItem> {
  const client = await cf(t);
  const normalized = paths
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => (p.startsWith("/") ? p : `/${p}`));
  if (!normalized.length) throw new HttpError(400, "ValidationException", "Enter at least one object path (for example, /*).");

  const res = await client.send(
    new CreateInvalidationCommand({
      DistributionId: distributionId,
      InvalidationBatch: {
        CallerReference: randomUUID(),
        Paths: { Quantity: normalized.length, Items: normalized },
      },
    }),
  );
  return {
    id: res.Invalidation?.Id ?? "",
    status: res.Invalidation?.Status ?? "InProgress",
    createTime: iso(res.Invalidation?.CreateTime),
    paths: normalized,
  };
}

// ---------- CloudFront Functions ----------

export async function listFunctions(t: Target): Promise<CloudFrontFunctionItem[]> {
  const client = await cf(t);
  const [devRes, liveRes] = await Promise.all([
    client.send(new ListFunctionsCommand({ Stage: "DEVELOPMENT" })).catch(() => null),
    client.send(new ListFunctionsCommand({ Stage: "LIVE" })).catch(() => null),
  ]);

  const byName = new Map<string, CloudFrontFunctionItem>();
  for (const s of devRes?.FunctionList?.Items ?? []) {
    if (!s.Name) continue;
    byName.set(s.Name, {
      name: s.Name,
      arn: s.FunctionMetadata?.FunctionARN ?? "",
      status: s.Status ?? "UNPUBLISHED",
      stage: "DEVELOPMENT",
      runtime: s.FunctionConfig?.Runtime ?? "cloudfront-js-2.0",
      comment: s.FunctionConfig?.Comment ?? "",
      createdTime: iso(s.FunctionMetadata?.CreatedTime),
      lastModifiedTime: iso(s.FunctionMetadata?.LastModifiedTime),
    });
  }
  for (const s of liveRes?.FunctionList?.Items ?? []) {
    if (!s.Name) continue;
    byName.set(s.Name, {
      name: s.Name,
      arn: s.FunctionMetadata?.FunctionARN ?? "",
      status: s.Status ?? "UNASSOCIATED",
      stage: "LIVE",
      runtime: s.FunctionConfig?.Runtime ?? "cloudfront-js-2.0",
      comment: s.FunctionConfig?.Comment ?? "",
      createdTime: iso(s.FunctionMetadata?.CreatedTime),
      lastModifiedTime: iso(s.FunctionMetadata?.LastModifiedTime),
    });
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export async function getFunction(
  t: Target,
  name: string,
  stage: "DEVELOPMENT" | "LIVE" = "DEVELOPMENT",
): Promise<CloudFrontFunctionItem> {
  const client = await cf(t);
  let desc;
  try {
    desc = await client.send(new DescribeFunctionCommand({ Name: name, Stage: stage as FunctionStage }));
  } catch (err) {
    if (stage === "LIVE") {
      desc = await client.send(new DescribeFunctionCommand({ Name: name, Stage: "DEVELOPMENT" }));
    } else if ((err as { name?: string }).name === "NoSuchFunctionExists") {
      throw new HttpError(404, "NoSuchFunctionExists", `CloudFront function '${name}' not found.`);
    } else {
      throw err;
    }
  }
  const s = desc.FunctionSummary;
  const resolvedStage = (s?.FunctionMetadata?.Stage === "LIVE" ? "LIVE" : "DEVELOPMENT") as "DEVELOPMENT" | "LIVE";
  const got = await client
    .send(new GetFunctionCommand({ Name: name, Stage: resolvedStage as FunctionStage }))
    .catch(() => null);
  const code = got?.FunctionCode ? Buffer.from(got.FunctionCode).toString("utf8") : "";

  return {
    name: s?.Name ?? name,
    arn: s?.FunctionMetadata?.FunctionARN ?? "",
    status: s?.Status ?? "UNPUBLISHED",
    stage: resolvedStage,
    runtime: s?.FunctionConfig?.Runtime ?? "cloudfront-js-2.0",
    comment: s?.FunctionConfig?.Comment ?? "",
    createdTime: iso(s?.FunctionMetadata?.CreatedTime),
    lastModifiedTime: iso(s?.FunctionMetadata?.LastModifiedTime),
    eTag: desc.ETag,
    code,
  };
}

export async function createFunction(
  t: Target,
  input: { name: string; comment?: string; runtime?: "cloudfront-js-1.0" | "cloudfront-js-2.0"; code: string; publish?: boolean },
): Promise<CloudFrontFunctionItem> {
  const client = await cf(t);
  const created = await client.send(
    new CreateFunctionCommand({
      Name: input.name.trim(),
      FunctionConfig: {
        Comment: input.comment?.trim() ?? "",
        Runtime: input.runtime ?? "cloudfront-js-2.0",
      },
      FunctionCode: Buffer.from(input.code, "utf8"),
    }),
  );
  if (input.publish && created.ETag) {
    await client.send(new PublishFunctionCommand({ Name: input.name.trim(), IfMatch: created.ETag }));
  }
  return getFunction(t, input.name.trim(), input.publish ? "LIVE" : "DEVELOPMENT");
}

export async function updateFunction(
  t: Target,
  input: { name: string; comment?: string; runtime?: "cloudfront-js-1.0" | "cloudfront-js-2.0"; code: string; publish?: boolean },
): Promise<CloudFrontFunctionItem> {
  const client = await cf(t);
  const desc = await client.send(new DescribeFunctionCommand({ Name: input.name, Stage: "DEVELOPMENT" }));
  const upd = await client.send(
    new UpdateFunctionCommand({
      Name: input.name,
      IfMatch: desc.ETag,
      FunctionConfig: {
        Comment: input.comment ?? desc.FunctionSummary?.FunctionConfig?.Comment ?? "",
        Runtime: input.runtime ?? desc.FunctionSummary?.FunctionConfig?.Runtime ?? "cloudfront-js-2.0",
      },
      FunctionCode: Buffer.from(input.code, "utf8"),
    }),
  );
  if (input.publish && upd.ETag) {
    await client.send(new PublishFunctionCommand({ Name: input.name, IfMatch: upd.ETag }));
  }
  return getFunction(t, input.name, input.publish ? "LIVE" : "DEVELOPMENT");
}

export async function publishFunction(t: Target, name: string): Promise<CloudFrontFunctionItem> {
  const client = await cf(t);
  const desc = await client.send(new DescribeFunctionCommand({ Name: name, Stage: "DEVELOPMENT" }));
  await client.send(new PublishFunctionCommand({ Name: name, IfMatch: desc.ETag }));
  return getFunction(t, name, "LIVE");
}

export async function testFunction(
  t: Target,
  input: { name: string; stage: "DEVELOPMENT" | "LIVE"; eventJson: string },
): Promise<CloudFrontFunctionTestResult> {
  const client = await cf(t);
  const desc = await client.send(new DescribeFunctionCommand({ Name: input.name, Stage: input.stage as FunctionStage }));
  const res = await client.send(
    new TestFunctionCommand({
      Name: input.name,
      IfMatch: desc.ETag,
      Stage: input.stage as FunctionStage,
      EventObject: Buffer.from(input.eventJson, "utf8"),
    }),
  );
  const tr = res.TestResult;
  return {
    computeUtilization: tr?.ComputeUtilization ?? "0",
    executionLogs: tr?.FunctionExecutionLogs ?? [],
    errorMessage: tr?.FunctionErrorMessage ?? "",
    functionOutput: tr?.FunctionOutput ?? "",
  };
}

export async function deleteFunction(t: Target, name: string) {
  const client = await cf(t);
  const desc = await client
    .send(new DescribeFunctionCommand({ Name: name, Stage: "LIVE" }))
    .catch(() => client.send(new DescribeFunctionCommand({ Name: name, Stage: "DEVELOPMENT" })));
  await client.send(new DeleteFunctionCommand({ Name: name, IfMatch: desc.ETag }));
}

// ---------- Live Edge Endpoint Tester & CloudWatch Metrics ----------

export async function testDistributionEndpoint(
  t: Target,
  input: { distributionId: string; method: string; path: string; hostHeader?: string },
): Promise<EdgeTestResult> {
  const client = await cf(t);
  const res = await client.send(new GetDistributionCommand({ Id: input.distributionId }));
  const dns = res.Distribution?.DomainName ?? "";
  if (!/^127\.0\.0\.1:\d{1,5}$/.test(dns)) {
    throw new HttpError(400, "ValidationException", `Distribution domain "${dns}" is not a local emulator edge socket.`);
  }
  const [host, portStr] = dns.split(":");
  const port = Number(portStr);
  const cleanPath = input.path.startsWith("/") ? input.path : `/${input.path}`;
  const method = ["GET", "HEAD", "POST", "OPTIONS"].includes(input.method.toUpperCase())
    ? input.method.toUpperCase()
    : "GET";
  const url = `http://${dns}${cleanPath}`;
  const started = performance.now();

  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host,
        port,
        path: cleanPath,
        method,
        timeout: 10_000,
        headers: {
          Host: input.hostHeader?.trim() || dns,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        let total = 0;
        response.on("data", (chunk: Buffer) => {
          if (total < 16_384) {
            chunks.push(chunk);
            total += chunk.length;
          }
        });
        response.on("end", () => {
          const headers: Record<string, string> = {};
          for (const [k, v] of Object.entries(response.headers)) {
            if (v !== undefined) headers[k] = Array.isArray(v) ? v.join(", ") : v;
          }
          resolve({
            url,
            method,
            status: response.statusCode ?? 0,
            statusText: response.statusMessage ?? "",
            durationMs: Math.round(performance.now() - started),
            headers,
            body: Buffer.concat(chunks).toString("utf8").slice(0, 16_384),
            xCache: headers["x-cache"],
          });
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("CloudFront edge request timed out.")));
    req.on("error", (err) => reject(new HttpError(502, "EdgeRequestFailed", err.message)));
    req.end();
  });
}

export async function getDistributionMetrics(t: Target, distributionId: string): Promise<CloudFrontMetricSeries[]> {
  const cw = await getClient("cloudwatch", t.port, t.region);
  const now = new Date();
  const start = new Date(now.getTime() - 60 * 60 * 1000);
  const specs = [
    { id: "requests", metric: "Requests", stat: "Sum", label: "Requests", unit: "Count" },
    { id: "bytes_down", metric: "BytesDownloaded", stat: "Sum", label: "Bytes downloaded", unit: "Bytes" },
    { id: "total_err", metric: "TotalErrorRate", stat: "Average", label: "Total error rate (%)", unit: "Percent" },
    { id: "err_4xx", metric: "4xxErrorRate", stat: "Average", label: "4xx error rate (%)", unit: "Percent" },
    { id: "err_5xx", metric: "5xxErrorRate", stat: "Average", label: "5xx error rate (%)", unit: "Percent" },
  ];

  const res = await cw
    .send(
      new GetMetricDataCommand({
        StartTime: start,
        EndTime: now,
        MetricDataQueries: specs.map((s) => ({
          Id: s.id,
          MetricStat: {
            Metric: {
              Namespace: "AWS/CloudFront",
              MetricName: s.metric,
              Dimensions: [
                { Name: "DistributionId", Value: distributionId },
                { Name: "Region", Value: "Global" },
              ],
            },
            Period: 60,
            Stat: s.stat,
          },
        })),
      }),
    )
    .catch(() => null);

  const byId = new Map((res?.MetricDataResults ?? []).map((r) => [r.Id ?? "", r]));
  return specs.map((s) => {
    const r = byId.get(s.id);
    return {
      id: s.id,
      label: s.label,
      unit: s.unit,
      timestamps: (r?.Timestamps ?? []).map((d) => d.toISOString()),
      values: r?.Values ?? [],
    };
  });
}
