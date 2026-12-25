// Amazon API Gateway HTTP APIs: routes, integrations, authorizers, CORS and stages.
// Shared by the pages and the API routes.

export const ACCOUNT = "000000000000";
export const DEFAULT_STAGE = "$default";
export const DEFAULT_ROUTE = "$default";

export interface Tag {
  key: string;
  value: string;
}

export interface Cors {
  allowOrigins: string[];
  allowHeaders: string[];
  allowMethods: string[];
  exposeHeaders: string[];
  maxAge?: number;
  allowCredentials: boolean;
}

export interface ApiSummary {
  id: string;
  name: string;
  description: string;
  protocol: string;
  endpoint: string;
  createdAt?: string;
  ipAddressType: string;
  disableDefaultEndpoint: boolean;
}

export interface ApiDetails extends ApiSummary {
  cors?: Cors;
  tags: Tag[];
}

export interface RouteDetails {
  id: string;
  key: string;
  target?: string;
  integrationId?: string;
  authorizationType: string;
  authorizerId?: string;
}

export type IntegrationKind = "lambda" | "http";

export interface IntegrationDetails {
  id: string;
  type: string;
  kind: IntegrationKind | "other";
  uri: string;
  method?: string;
  payloadVersion: string;
  timeoutMs: number;
  description: string;
}

export interface AuthorizerDetails {
  id: string;
  name: string;
  type: "JWT" | "REQUEST" | string;
  identitySource: string[];
  issuer?: string;
  audience: string[];
  functionArn?: string;
  payloadVersion?: string;
  simpleResponses: boolean;
  ttlSeconds?: number;
}

export interface StageDetails {
  name: string;
  description: string;
  autoDeploy: boolean;
  deploymentId?: string;
  lastStatus?: string;
  createdAt?: string;
  updatedAt?: string;
  variables: Record<string, string>;
  burstLimit?: number;
  rateLimit?: number;
  logArn?: string;
  logFormat?: string;
  invokeUrl: string;
}

export interface DeploymentDetails {
  id: string;
  status: string;
  description: string;
  autoDeployed: boolean;
  createdAt?: string;
}

export const apiHref = (id: string, tab?: string) => `/apigateway/api?id=${encodeURIComponent(id)}${tab ? `&tab=${tab}` : ""}`;
export const executeArn = (region: string, apiId: string) => `arn:aws:execute-api:${region}:${ACCOUNT}:${apiId}`;
/** The URL of a stage: the $default stage is served from the API's base URL. */
export const invokeUrl = (endpoint: string, stage: string) => (stage === DEFAULT_STAGE ? endpoint : `${endpoint}/${stage}`);

/** The function ARN in a Lambda authorizer URI (arn:aws:apigateway:region:lambda:path/2015-03-31/functions/<arn>/invocations). */
export const functionOfUri = (uri: string) => uri.match(/functions\/(arn:aws:lambda:[^/]+)\/invocations/)?.[1] ?? uri;
export const authorizerUri = (region: string, functionArn: string) => `arn:aws:apigateway:${region}:lambda:path/2015-03-31/functions/${functionArn}/invocations`;

export function apiNameError(name: string): string | null {
  if (!name.trim()) return "Enter a name for the API.";
  if (name.length > 128) return "A name can have up to 128 characters.";
  return null;
}

// ---------- Routes ----------

export const METHODS = ["ANY", "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;

export const routeKey = (method: string, path: string) => (path === DEFAULT_ROUTE ? DEFAULT_ROUTE : `${method} ${path}`);
export function splitRouteKey(key: string): { method: string; path: string } {
  if (key === DEFAULT_ROUTE) return { method: "ANY", path: DEFAULT_ROUTE };
  const [method, ...rest] = key.split(" ");
  return { method, path: rest.join(" ") };
}

export function routePathError(path: string): string | null {
  if (path === DEFAULT_ROUTE) return null;
  if (!path.startsWith("/")) return "A path starts with a slash (/), such as /pets, or is $default.";
  if (path.length > 1 && path.endsWith("/")) return "A path can't end with a slash.";
  if (/\/\//.test(path)) return "A path can't have an empty part (//).";
  const parts = path.split("/").slice(1);
  for (const [i, part] of parts.entries()) {
    if (part.includes("{") || part.includes("}")) {
      if (!/^\{[A-Za-z0-9._-]+\+?\}$/.test(part)) return "A path variable fills a whole part of the path, such as /pets/{petId}.";
      if (part.endsWith("+}") && i !== parts.length - 1) return "A greedy path variable, such as {proxy+}, must be the last part of the path.";
    } else if (!/^[A-Za-z0-9._~:@!$&'()*,;=-]*$/.test(part)) return "Use letters, numbers, path variables in braces and these characters: . _ - ~";
  }
  return null;
}

// ---------- Integrations ----------

export interface IntegrationForm {
  kind: IntegrationKind;
  functionArn: string;
  payloadVersion: "1.0" | "2.0";
  grantPermission: boolean;
  method: string;
  url: string;
  timeoutMs: string;
  description: string;
}

export const defaultIntegration = (): IntegrationForm => ({
  kind: "lambda",
  functionArn: "",
  payloadVersion: "2.0",
  grantPermission: true,
  method: "ANY",
  url: "",
  timeoutMs: "30000",
  description: "",
});

export function integrationError(f: IntegrationForm): string | null {
  if (f.kind === "lambda" && !f.functionArn) return "Choose a Lambda function.";
  if (f.kind === "http") {
    if (!/^https?:\/\/[^\s/]+/.test(f.url)) return "Enter a URL that starts with http:// or https://.";
  }
  if (!/^\d+$/.test(f.timeoutMs) || Number(f.timeoutMs) < 50 || Number(f.timeoutMs) > 30000) return "The timeout is between 50 and 30,000 milliseconds.";
  if (f.description.length > 1024) return "A description can have up to 1,024 characters.";
  return null;
}

export function integrationFormFrom(i: IntegrationDetails): IntegrationForm {
  return {
    ...defaultIntegration(),
    kind: i.kind === "http" ? "http" : "lambda",
    functionArn: i.kind === "lambda" ? i.uri : "",
    payloadVersion: i.payloadVersion === "1.0" ? "1.0" : "2.0",
    grantPermission: false,
    method: i.method ?? "ANY",
    url: i.kind === "http" ? i.uri : "",
    timeoutMs: String(i.timeoutMs),
    description: i.description,
  };
}

export const integrationLabel = (i: Pick<IntegrationDetails, "kind" | "uri" | "method">) =>
  i.kind === "lambda" ? `Lambda: ${i.uri.split(":").pop()}` : i.kind === "http" ? `HTTP ${i.method ?? "ANY"}: ${i.uri}` : i.uri;

// ---------- Authorizers ----------

export interface AuthorizerForm {
  type: "JWT" | "REQUEST";
  name: string;
  identitySource: string;
  issuer: string;
  audience: string;
  functionArn: string;
  payloadVersion: "1.0" | "2.0";
  simpleResponses: boolean;
  ttlSeconds: string;
  grantPermission: boolean;
}

export const defaultAuthorizer = (): AuthorizerForm => ({
  type: "JWT",
  name: "",
  identitySource: "$request.header.Authorization",
  issuer: "",
  audience: "",
  functionArn: "",
  payloadVersion: "2.0",
  simpleResponses: true,
  ttlSeconds: "300",
  grantPermission: true,
});

const list = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
export const identitySources = (f: Pick<AuthorizerForm, "identitySource">) => list(f.identitySource);
export const audiences = (f: Pick<AuthorizerForm, "audience">) => list(f.audience);

export function authorizerError(f: AuthorizerForm): string | null {
  if (!f.name.trim()) return "Enter a name.";
  if (f.name.length > 128) return "A name can have up to 128 characters.";
  const sources = identitySources(f);
  if (f.type === "JWT") {
    if (sources.length !== 1) return "A JWT authorizer reads one identity source, such as $request.header.Authorization.";
    if (!/^https:\/\/\S+$/.test(f.issuer)) return "Enter an issuer URL that starts with https://.";
    if (!audiences(f).length) return "Enter at least one audience.";
  } else {
    if (!f.functionArn) return "Choose a Lambda function.";
    if (!/^\d+$/.test(f.ttlSeconds) || Number(f.ttlSeconds) > 3600) return "Caching lasts between 0 and 3,600 seconds.";
    if (Number(f.ttlSeconds) > 0 && !sources.length) return "Caching needs at least one identity source.";
  }
  if (sources.some((s) => !s.startsWith("$"))) return "Each identity source starts with $, such as $request.header.Authorization.";
  return null;
}

export function authorizerFormFrom(a: AuthorizerDetails): AuthorizerForm {
  return {
    ...defaultAuthorizer(),
    type: a.type === "REQUEST" ? "REQUEST" : "JWT",
    name: a.name,
    identitySource: a.identitySource.join(", "),
    issuer: a.issuer ?? "",
    audience: a.audience.join(", "),
    functionArn: a.functionArn ?? "",
    payloadVersion: a.payloadVersion === "1.0" ? "1.0" : "2.0",
    simpleResponses: a.simpleResponses,
    ttlSeconds: String(a.ttlSeconds ?? 0),
    grantPermission: false,
  };
}

// ---------- CORS ----------

export interface CorsForm {
  allowOrigins: string;
  allowHeaders: string;
  allowMethods: string[];
  exposeHeaders: string;
  maxAge: string;
  allowCredentials: boolean;
}

export const corsFormFrom = (c?: Cors): CorsForm => ({
  allowOrigins: (c?.allowOrigins ?? []).join(", "),
  allowHeaders: (c?.allowHeaders ?? []).join(", "),
  allowMethods: c?.allowMethods ?? [],
  exposeHeaders: (c?.exposeHeaders ?? []).join(", "),
  maxAge: c?.maxAge === undefined ? "" : String(c.maxAge),
  allowCredentials: c?.allowCredentials ?? false,
});

export function corsOf(f: CorsForm): Cors {
  return {
    allowOrigins: list(f.allowOrigins),
    allowHeaders: list(f.allowHeaders),
    allowMethods: f.allowMethods,
    exposeHeaders: list(f.exposeHeaders),
    maxAge: f.maxAge.trim() ? Number(f.maxAge) : undefined,
    allowCredentials: f.allowCredentials,
  };
}

export function corsError(f: CorsForm): string | null {
  const c = corsOf(f);
  if (c.allowOrigins.some((o) => o !== "*" && !/^https?:\/\/\S+$/.test(o))) return "Each origin is * or starts with http:// or https://, such as https://www.example.com.";
  if (f.maxAge.trim() && (!/^\d+$/.test(f.maxAge) || Number(f.maxAge) > 86400)) return "Max age is between 0 and 86,400 seconds.";
  if (c.allowCredentials && c.allowOrigins.includes("*")) return "With credentials allowed, list the origins: * isn't allowed.";
  return null;
}

// ---------- Stages ----------

export interface StageForm {
  name: string;
  description: string;
  autoDeploy: boolean;
  variables: Tag[];
  burstLimit: string;
  rateLimit: string;
  logging: boolean;
  logArn: string;
  logFormat: string;
}

export const DEFAULT_LOG_FORMAT = '{ "requestId":"$context.requestId", "ip": "$context.identity.sourceIp", "requestTime":"$context.requestTime", "httpMethod":"$context.httpMethod","routeKey":"$context.routeKey", "status":"$context.status","protocol":"$context.protocol", "responseLength":"$context.responseLength" }';

export const defaultStage = (): StageForm => ({
  name: "",
  description: "",
  autoDeploy: false,
  variables: [],
  burstLimit: "",
  rateLimit: "",
  logging: false,
  logArn: "",
  logFormat: DEFAULT_LOG_FORMAT,
});

export function stageFormFrom(s: StageDetails): StageForm {
  return {
    name: s.name,
    description: s.description,
    autoDeploy: s.autoDeploy,
    variables: Object.entries(s.variables).map(([key, value]) => ({ key, value })),
    burstLimit: s.burstLimit === undefined ? "" : String(s.burstLimit),
    rateLimit: s.rateLimit === undefined ? "" : String(s.rateLimit),
    logging: !!s.logArn,
    logArn: s.logArn ?? "",
    logFormat: s.logFormat || DEFAULT_LOG_FORMAT,
  };
}

export function stageError(f: StageForm, creating: boolean): string | null {
  if (creating) {
    if (!f.name) return "Enter a stage name.";
    if (f.name !== DEFAULT_STAGE && !/^[A-Za-z0-9_-]{1,128}$/.test(f.name)) return "A stage name has up to 128 letters, numbers, hyphens and underscores, or is $default.";
  }
  if (f.description.length > 1024) return "A description can have up to 1,024 characters.";
  for (const v of f.variables) {
    if (!/^[A-Za-z0-9]{1,64}$/.test(v.key)) return "A stage variable name has up to 64 letters and numbers.";
    if (!/^[A-Za-z0-9\-._~:/?#&=,]{1,512}$/.test(v.value)) return `Stage variable ${v.key}: a value has up to 512 letters, numbers and these characters: - . _ ~ : / ? # & = ,`;
  }
  if (new Set(f.variables.map((v) => v.key)).size !== f.variables.length) return "Each stage variable name can be used only once.";
  if (f.burstLimit.trim() && !/^\d+$/.test(f.burstLimit)) return "The burst limit is a whole number of requests.";
  if (f.rateLimit.trim() && !/^\d+(\.\d+)?$/.test(f.rateLimit)) return "The rate limit is a number of requests per second.";
  if (f.logging) {
    if (!f.logArn) return "Choose the log group for access logs.";
    if (!f.logFormat.includes("$context.requestId")) return "The log format must include $context.requestId.";
  }
  return null;
}

// ---------- Create API wizard ----------

export interface WizardIntegration extends IntegrationForm {
  /** A name the routes step uses to point at this integration. */
  key: string;
}

export interface WizardRoute {
  method: string;
  path: string;
  /** The key of an integration from step 1. */
  target: string;
}

export interface CreateApiForm {
  integrations: WizardIntegration[];
  name: string;
  ipAddressType: "ipv4" | "dualstack";
  routes: WizardRoute[];
  stages: { name: string; autoDeploy: boolean }[];
}

export const defaultCreateApi = (): CreateApiForm => ({
  integrations: [],
  name: "",
  ipAddressType: "ipv4",
  routes: [],
  stages: [{ name: DEFAULT_STAGE, autoDeploy: true }],
});

/** The route the console suggests for an integration: ANY /<function name>, or ANY / for an HTTP URL. */
export const suggestedRoute = (i: IntegrationForm): Omit<WizardRoute, "target"> => ({
  method: "ANY",
  path: i.kind === "lambda" ? `/${i.functionArn.split(":").pop()}` : "/",
});

export function createApiStepError(f: CreateApiForm, step: number): string | null {
  if (step === 0) {
    for (const [n, i] of f.integrations.entries()) {
      const e = integrationError(i);
      if (e) return `Integration ${n + 1}: ${e}`;
    }
    return apiNameError(f.name);
  }
  if (step === 1) {
    const keys = new Set<string>();
    for (const r of f.routes) {
      const e = routePathError(r.path);
      if (e) return e;
      const k = routeKey(r.method, r.path);
      if (keys.has(k)) return `The route ${k} is listed twice.`;
      keys.add(k);
      if (!f.integrations.some((i) => i.key === r.target)) return `Choose an integration target for ${k}.`;
    }
    return null;
  }
  if (step === 2) {
    const names = new Set<string>();
    for (const s of f.stages) {
      const e = stageError({ ...defaultStage(), name: s.name }, true);
      if (e) return e;
      if (names.has(s.name)) return `The stage ${s.name} is listed twice.`;
      names.add(s.name);
    }
    return null;
  }
  return null;
}

export function createApiError(f: CreateApiForm): string | null {
  return createApiStepError(f, 0) ?? createApiStepError(f, 1) ?? createApiStepError(f, 2);
}

export function definitionError(text: string): string | null {
  if (!text.trim()) return "Paste or upload an OpenAPI 3 definition.";
  const t = text.trim();
  if (t.startsWith("{")) {
    try {
      const v = JSON.parse(t);
      if (!v.openapi) return "The definition needs an openapi field, such as \"openapi\": \"3.0.1\". HTTP APIs import OpenAPI 3.";
    } catch (e) {
      return `This isn't valid JSON: ${(e as Error).message}`;
    }
  } else if (!/^openapi\s*:/m.test(t)) return "The definition needs an openapi field, such as openapi: 3.0.1. HTTP APIs import OpenAPI 3.";
  return null;
}

export function tagsError(tags: Tag[]): string | null {
  if (tags.length > 50) return "You can add up to 50 tags.";
  if (tags.some((t) => !t.key.trim())) return "Enter a key for each tag.";
  if (tags.some((t) => t.key.toLowerCase().startsWith("aws:"))) return "A tag key can't start with aws:.";
  if (new Set(tags.map((t) => t.key)).size !== tags.length) return "Each tag key can be used only once.";
  return null;
}
