import "server-only";
import {
  cfFunctionFormError,
  distributionFormError,
  oacFormError,
  PRICE_CLASSES,
  VIEWER_PROTOCOL_POLICIES,
  type CacheBehaviorItem,
  type CustomErrorResponseItem,
  type FunctionAssociationItem,
  type OriginKind,
  type PriceClass,
  type TagPair,
  type ViewerProtocolPolicy,
} from "@/lib/cloudfront";
import { HttpError } from "@/server/http";
import { obj } from "@/server/routes/sqs";
import type { CreateDistributionInput } from "@/server/services/cloudfront";

export { obj };

const bad = (message: string) => new HttpError(400, "ValidationException", message);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const check = <T,>(value: T, problem: string | null): T => {
  if (problem) throw bad(problem);
  return value;
};

const VALID_PRICE_CLASSES = new Set<string>(PRICE_CLASSES);
const VALID_VIEWER_POLICIES = new Set<string>(VIEWER_PROTOCOL_POLICIES);
const VALID_ORIGIN_KINDS = new Set<OriginKind>(["s3", "alb", "custom"]);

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

export function functionAssociationsParam(v: unknown): FunctionAssociationItem[] {
  return (Array.isArray(v) ? v : [])
    .map((x) => {
      const o = obj(x);
      const eventType = o.eventType === "viewer-response" ? "viewer-response" : "viewer-request";
      return { eventType: eventType as "viewer-request" | "viewer-response", functionArn: str(o.functionArn).trim() };
    })
    .filter((a) => Boolean(a.functionArn));
}

export function errorPagesParam(v: unknown): CustomErrorResponseItem[] {
  return (Array.isArray(v) ? v : [])
    .map((x) => {
      const o = obj(x);
      return {
        errorCode: Math.round(num(o.errorCode, 404)),
        responsePagePath: str(o.responsePagePath).trim() || undefined,
        responseCode: str(o.responseCode).trim() || undefined,
        errorCachingMinTtl: Math.max(0, Math.round(num(o.errorCachingMinTtl, 10))),
      };
    })
    .filter((e) => e.errorCode >= 400 && e.errorCode <= 599);
}

export function allowedMethodsParam(v: unknown): CacheBehaviorItem["allowedMethods"] {
  const s = str(v).toUpperCase();
  if (s === "ALL") return "ALL";
  if (s === "GET_HEAD_OPTIONS") return "GET_HEAD_OPTIONS";
  return "GET_HEAD";
}

export function originInputParam(v: unknown) {
  const o = obj(v);
  const kindRaw = str(o.kind).toLowerCase() as OriginKind;
  const kind: OriginKind = VALID_ORIGIN_KINDS.has(kindRaw) ? kindRaw : "s3";
  const protocolRaw = str(o.protocolPolicy);
  const protocolPolicy: "http-only" | "https-only" | "match-viewer" =
    protocolRaw === "https-only" || protocolRaw === "match-viewer" ? protocolRaw : "http-only";
  return {
    id: str(o.id).trim() || undefined,
    kind,
    s3Bucket: str(o.s3Bucket).trim() || undefined,
    albDnsName: str(o.albDnsName).trim() || undefined,
    customDomain: str(o.customDomain).trim() || undefined,
    originPath: str(o.originPath).trim() || undefined,
    httpPort: Math.round(num(o.httpPort, 80)),
    httpsPort: Math.round(num(o.httpsPort, 443)),
    protocolPolicy,
    useOac: o.useOac !== false,
    originAccessControlId: str(o.originAccessControlId).trim() || undefined,
    applyBucketPolicy: o.applyBucketPolicy !== false,
  };
}

export function createDistributionParam(v: unknown): CreateDistributionInput {
  const x = obj(v);
  const origin = originInputParam(x.origin);
  const aliases = (Array.isArray(x.aliases) ? x.aliases : [])
    .filter((s): s is string => typeof s === "string")
    .map((s) => s.trim())
    .filter(Boolean);
  const acmCertificateArn = str(x.acmCertificateArn).trim() || undefined;

  check(
    origin,
    distributionFormError({
      originKind: origin.kind,
      s3Bucket: origin.s3Bucket,
      albDnsName: origin.albDnsName,
      customDomain: origin.customDomain,
      httpPort: origin.httpPort,
      aliases,
      acmCertificateArn,
    }),
  );

  const vpRaw = str(x.viewerProtocolPolicy);
  const viewerProtocolPolicy: ViewerProtocolPolicy = VALID_VIEWER_POLICIES.has(vpRaw)
    ? (vpRaw as ViewerProtocolPolicy)
    : "allow-all";

  const pcRaw = str(x.priceClass);
  const priceClass: PriceClass = VALID_PRICE_CLASSES.has(pcRaw) ? (pcRaw as PriceClass) : "PriceClass_All";

  return {
    origin,
    defaultRootObject: str(x.defaultRootObject).trim() || undefined,
    viewerProtocolPolicy,
    allowedMethods: allowedMethodsParam(x.allowedMethods),
    cachePolicyId: str(x.cachePolicyId).trim() || undefined,
    compress: x.compress !== false,
    functionAssociations: functionAssociationsParam(x.functionAssociations),
    customErrorResponses: errorPagesParam(x.customErrorResponses),
    priceClass,
    aliases,
    acmCertificateArn,
    comment: str(x.comment).trim() || undefined,
    enabled: x.enabled !== false,
    tags: tagsParam(x.tags),
  };
}

export function createOacParam(v: unknown) {
  const x = obj(v);
  const name = check(str(x.name).trim(), oacFormError({ name: str(x.name) }));
  const sb = str(x.signingBehavior);
  const signingBehavior: "always" | "never" | "no-override" =
    sb === "never" || sb === "no-override" ? sb : "always";
  return {
    name,
    description: str(x.description).trim() || undefined,
    originType: (str(x.originType) === "lambda" ? "lambda" : "s3") as "s3" | "lambda",
    signingBehavior,
  };
}

export function cfFunctionParam(v: unknown) {
  const x = obj(v);
  const name = str(x.name).trim();
  const code = str(x.code);
  check(name, cfFunctionFormError({ name, code }));
  const runtime: "cloudfront-js-1.0" | "cloudfront-js-2.0" =
    x.runtime === "cloudfront-js-1.0" ? "cloudfront-js-1.0" : "cloudfront-js-2.0";
  return {
    name,
    comment: str(x.comment).trim() || undefined,
    runtime,
    code,
    publish: x.publish === true,
  };
}
