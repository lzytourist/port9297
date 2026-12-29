/**
 * Shared types, constants, starter CloudFront Functions, OAC S3 policy builder,
 * status indicators, and validators for Amazon CloudFront.
 * Pure functions: safe in browser and server.
 */

export interface TagPair {
  key: string;
  value: string;
}

/** Standard AWS CloudFront Alias Hosted Zone ID for Route 53 Alias records. */
export const CLOUDFRONT_HOSTED_ZONE_ID = "Z2FDTNDATAQYW2";

export const MANAGED_CACHE_POLICIES = {
  CachingOptimized: "658327ea-f89d-4fab-a63d-7e88639e58f6",
  CachingDisabled: "4135ea2d-6df8-44a3-9df3-4b5a84be39ad",
  CachingOptimizedForUncompressedObjects: "b2884449-e4de-46a7-ac36-70bc7f1ddd6d",
} as const;

export const PRICE_CLASSES = ["PriceClass_All", "PriceClass_200", "PriceClass_100"] as const;
export type PriceClass = (typeof PRICE_CLASSES)[number];

export const VIEWER_PROTOCOL_POLICIES = ["allow-all", "redirect-to-https", "https-only"] as const;
export type ViewerProtocolPolicy = (typeof VIEWER_PROTOCOL_POLICIES)[number];

export type OriginKind = "s3" | "alb" | "custom";

export interface DistributionOriginItem {
  id: string;
  domainName: string;
  originPath: string;
  kind: OriginKind;
  s3BucketName?: string;
  originAccessControlId?: string;
  httpPort?: number;
  httpsPort?: number;
  protocolPolicy?: "http-only" | "https-only" | "match-viewer";
}

export interface FunctionAssociationItem {
  eventType: "viewer-request" | "viewer-response";
  functionArn: string;
}

export interface CacheBehaviorItem {
  pathPattern: string;
  targetOriginId: string;
  viewerProtocolPolicy: string;
  allowedMethods: "GET_HEAD" | "GET_HEAD_OPTIONS" | "ALL";
  cachePolicyId?: string;
  compress: boolean;
  functionAssociations: FunctionAssociationItem[];
}

export interface CustomErrorResponseItem {
  errorCode: number;
  responsePagePath?: string;
  responseCode?: string;
  errorCachingMinTtl?: number;
}

export interface DistributionSummaryItem {
  id: string;
  arn: string;
  domainName: string;
  status: string;
  enabled: boolean;
  comment: string;
  aliases: string[];
  originsCount: number;
  primaryOriginDomain: string;
  priceClass: string;
  httpVersion: string;
  lastModifiedTime?: string;
}

export interface InvalidationItem {
  id: string;
  status: string;
  createTime?: string;
  paths: string[];
}

export interface DistributionDetails extends DistributionSummaryItem {
  eTag: string;
  defaultRootObject: string;
  origins: DistributionOriginItem[];
  defaultCacheBehavior: Omit<CacheBehaviorItem, "pathPattern">;
  cacheBehaviors: CacheBehaviorItem[];
  customErrorResponses: CustomErrorResponseItem[];
  acmCertificateArn?: string;
  minimumProtocolVersion?: string;
  invalidations: InvalidationItem[];
  tags: TagPair[];
}

export interface OriginAccessControlItem {
  id: string;
  name: string;
  description: string;
  originType: string;
  signingProtocol: string;
  signingBehavior: string;
  eTag?: string;
}

export interface CloudFrontFunctionItem {
  name: string;
  arn: string;
  status: string;
  stage: "DEVELOPMENT" | "LIVE";
  runtime: string;
  comment: string;
  createdTime?: string;
  lastModifiedTime?: string;
  eTag?: string;
  code?: string;
}

export interface CloudFrontFunctionTestResult {
  computeUtilization: string;
  executionLogs: string[];
  errorMessage: string;
  functionOutput: string;
}

export interface EdgeTestResult {
  url: string;
  method: string;
  status: number;
  statusText: string;
  durationMs: number;
  headers: Record<string, string>;
  body: string;
  xCache?: string;
}

export interface CachePolicyOption {
  id: string;
  name: string;
  type: "managed" | "custom";
  comment?: string;
}

export interface CloudFrontMetricSeries {
  id: string;
  label: string;
  unit: string;
  timestamps: string[];
  values: number[];
}

export const SAMPLE_CF_FUNCTIONS: {
  id: string;
  label: string;
  eventType: "viewer-request" | "viewer-response";
  comment: string;
  code: string;
}[] = [
  {
    id: "security-headers",
    label: "Add security & custom response headers (viewer-response)",
    eventType: "viewer-response",
    comment: "Injects standard security headers and X-Powered-By-Edge header",
    code: `function handler(event) {
  var response = event.response;
  var headers = response.headers;
  headers["strict-transport-security"] = { value: "max-age=63072000; includeSubdomains" };
  headers["x-content-type-options"] = { value: "nosniff" };
  headers["x-frame-options"] = { value: "DENY" };
  headers["x-edge-runtime"] = { value: "cloudfront-js-2.0" };
  return response;
}
`,
  },
  {
    id: "spa-rewrite",
    label: "SPA / directory index URL rewrite (viewer-request)",
    eventType: "viewer-request",
    comment: "Rewrites extensionless paths to /index.html",
    code: `function handler(event) {
  var request = event.request;
  var uri = request.uri;
  if (uri.endsWith("/")) {
    request.uri += "index.html";
  } else if (!uri.includes(".")) {
    request.uri = "/index.html";
  }
  return request;
}
`,
  },
];

export function defaultFunctionTestEvent(
  eventType: "viewer-request" | "viewer-response",
  uri = "/index.html",
): string {
  const base: Record<string, unknown> = {
    version: "1.0",
    context: { eventType },
    viewer: { ip: "127.0.0.1" },
    request: {
      method: "GET",
      uri: uri.startsWith("/") ? uri : `/${uri}`,
      headers: { host: { value: "cdn.example.com" } },
      cookies: {},
      querystring: {},
    },
  };
  if (eventType === "viewer-response") {
    base.response = {
      statusCode: 200,
      statusDescription: "OK",
      headers: { "content-type": { value: "text/html" } },
      cookies: {},
    };
  }
  return JSON.stringify(base, null, 2);
}

export function cfStatusIndicator(
  status: string,
  enabled = true,
): { type: "success" | "in-progress" | "stopped" | "pending"; label: string } {
  if (!enabled && status === "Deployed") return { type: "stopped", label: "Disabled" };
  if (status === "Deployed" || status === "Completed") return { type: "success", label: status };
  if (status === "InProgress") return { type: "in-progress", label: "Deploying" };
  return { type: "pending", label: status || "Unknown" };
}

const S3_ORIGIN_RE = /^([a-z0-9.-]+)\.s3(?:\.[a-z0-9-]+)?\.amazonaws\.com$/i;

export function parseS3BucketFromOriginDomain(domainName: string): string | null {
  const m = S3_ORIGIN_RE.exec(domainName.trim());
  return m ? m[1] : null;
}

/**
 * Splits a host or `host:port` endpoint (e.g. `127.0.0.1:43210` or `http://127.0.0.1:8080`)
 * into `{ host, port }`, keeping CloudFront custom origin `DomainName` free of `:port`.
 */
export function parseHostAndPort(endpoint: string, defaultPort = 80): { host: string; port: number } {
  const cleaned = endpoint
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "");
  const colonIdx = cleaned.lastIndexOf(":");
  if (colonIdx > 0) {
    const maybePort = Number(cleaned.slice(colonIdx + 1));
    if (Number.isInteger(maybePort) && maybePort >= 1 && maybePort <= 65535) {
      return { host: cleaned.slice(0, colonIdx), port: maybePort };
    }
  }
  return { host: cleaned, port: defaultPort };
}

export function buildOacBucketPolicyStatement(bucketName: string, distributionArn: string) {
  return {
    Sid: "AllowCloudFrontServicePrincipalReadOnly",
    Effect: "Allow",
    Principal: { Service: "cloudfront.amazonaws.com" },
    Action: "s3:GetObject",
    Resource: `arn:aws:s3:::${bucketName}/*`,
    Condition: {
      StringEquals: {
        "AWS:SourceArn": distributionArn,
      },
    },
  };
}

export function distributionFormError(input: {
  originKind: OriginKind;
  s3Bucket?: string;
  albDnsName?: string;
  customDomain?: string;
  httpPort?: number;
  aliases?: string[];
  acmCertificateArn?: string;
}): string | null {
  if (input.originKind === "s3" && !input.s3Bucket?.trim()) {
    return "Select an S3 bucket for the origin.";
  }
  if (input.originKind === "alb" && !input.albDnsName?.trim()) {
    return "Select an Application Load Balancer for the origin.";
  }
  if (input.originKind === "custom") {
    const { host, port } = parseHostAndPort(input.customDomain ?? "", input.httpPort ?? 80);
    if (!host) return "Enter an origin domain name or IP address.";
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return "Origin HTTP port must be between 1 and 65535.";
    }
  }
  if ((input.aliases?.length ?? 0) > 0 && !input.acmCertificateArn?.trim()) {
    // Allowed with default cert in emulator, but no error needed if empty; just validate non-empty alias format
    for (const a of input.aliases ?? []) {
      if (/\s/.test(a)) return `Alternate domain name "${a}" cannot contain whitespace.`;
    }
  }
  return null;
}

export function oacFormError(input: { name: string }): string | null {
  const n = input.name.trim();
  if (!n) return "Enter a name for the origin access control.";
  if (n.length > 64) return "Name must be 64 characters or fewer.";
  return null;
}

export function cfFunctionFormError(input: { name: string; code: string }): string | null {
  const n = input.name.trim();
  if (!n) return "Enter a function name.";
  if (!/^[a-zA-Z0-9-_]{1,64}$/.test(n)) {
    return "Function name may contain only letters, numbers, hyphens, and underscores (max 64 characters).";
  }
  if (!input.code.trim()) return "Enter JavaScript function code containing a handler(event) function.";
  return null;
}
