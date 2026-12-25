import "server-only";
import {
  apiNameError,
  authorizerError,
  corsError,
  createApiError,
  defaultAuthorizer,
  defaultIntegration,
  defaultStage,
  definitionError,
  integrationError,
  METHODS,
  routePathError,
  stageError,
  tagsError,
  type AuthorizerForm,
  type CorsForm,
  type CreateApiForm,
  type IntegrationForm,
  type StageForm,
  type Tag,
} from "@/lib/apigw";
import { HttpError } from "@/server/http";
import { obj } from "@/server/routes/sqs";

export { obj };
const bad = (message: string) => new HttpError(400, "BadRequestException", message);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const arr = (v: unknown) => (Array.isArray(v) ? v : []);
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);
const check = <T>(value: T, problem: string | null): T => {
  if (problem) throw bad(problem);
  return value;
};

/** A required query parameter, such as the API ID. */
export function queryParam(request: Request, key: string, label = key): string {
  const v = new URL(request.url).searchParams.get(key) ?? "";
  if (!v || v.length > 256) throw bad(`Choose ${label}.`);
  return v;
}
export const apiIdParam = (request: Request) => queryParam(request, "id", "an API");

export const tagsParam = (v: unknown): Tag[] => {
  const tags = arr(v).map((x) => ({ key: str(obj(x).key), value: str(obj(x).value) }));
  return check(tags, tagsError(tags));
};

export function integrationParam(v: unknown): IntegrationForm {
  const x = obj(v);
  const d = defaultIntegration();
  const f: IntegrationForm = {
    kind: oneOf(x.kind, ["lambda", "http"] as const, "lambda"),
    functionArn: str(x.functionArn),
    payloadVersion: oneOf(x.payloadVersion, ["1.0", "2.0"] as const, "2.0"),
    grantPermission: x.grantPermission !== false,
    method: oneOf(x.method, METHODS, "ANY"),
    url: str(x.url),
    timeoutMs: str(x.timeoutMs) || d.timeoutMs,
    description: str(x.description),
  };
  return check(f, integrationError(f));
}

export function authorizerParam(v: unknown): AuthorizerForm {
  const x = obj(v);
  const d = defaultAuthorizer();
  const f: AuthorizerForm = {
    type: oneOf(x.type, ["JWT", "REQUEST"] as const, "JWT"),
    name: str(x.name),
    identitySource: str(x.identitySource),
    issuer: str(x.issuer),
    audience: str(x.audience),
    functionArn: str(x.functionArn),
    payloadVersion: oneOf(x.payloadVersion, ["1.0", "2.0"] as const, "2.0"),
    simpleResponses: x.simpleResponses !== false,
    ttlSeconds: str(x.ttlSeconds) || d.ttlSeconds,
    grantPermission: x.grantPermission !== false,
  };
  return check(f, authorizerError(f));
}

export function corsParam(v: unknown): CorsForm {
  const x = obj(v);
  const f: CorsForm = {
    allowOrigins: str(x.allowOrigins),
    allowHeaders: str(x.allowHeaders),
    allowMethods: arr(x.allowMethods).map(str).filter((m) => m === "*" || (METHODS as readonly string[]).includes(m)),
    exposeHeaders: str(x.exposeHeaders),
    maxAge: str(x.maxAge),
    allowCredentials: x.allowCredentials === true,
  };
  return check(f, corsError(f));
}

export function stageParam(v: unknown, creating: boolean): StageForm {
  const x = obj(v);
  const d = defaultStage();
  const f: StageForm = {
    name: str(x.name),
    description: str(x.description),
    autoDeploy: x.autoDeploy === true,
    variables: arr(x.variables).map((y) => ({ key: str(obj(y).key), value: str(obj(y).value) })),
    burstLimit: str(x.burstLimit),
    rateLimit: str(x.rateLimit),
    logging: x.logging === true,
    logArn: str(x.logArn),
    logFormat: str(x.logFormat) || d.logFormat,
  };
  return check(f, stageError(f, creating));
}

export function createApiParam(v: unknown): CreateApiForm {
  const x = obj(v);
  const f: CreateApiForm = {
    name: str(x.name),
    ipAddressType: oneOf(x.ipAddressType, ["ipv4", "dualstack"] as const, "ipv4"),
    integrations: arr(x.integrations).map((i) => ({ ...integrationParam(i), key: str(obj(i).key) })),
    routes: arr(x.routes).map((r) => ({ method: oneOf(obj(r).method, METHODS, "ANY"), path: str(obj(r).path), target: str(obj(r).target) })),
    stages: arr(x.stages).map((s) => ({ name: str(obj(s).name), autoDeploy: obj(s).autoDeploy === true })),
  };
  return check(f, createApiError(f));
}

export function routeParam(v: unknown): { method: string; path: string } {
  const x = obj(v);
  const method = oneOf(x.method, METHODS, "ANY");
  const path = str(x.path);
  return check({ method, path }, routePathError(path));
}

export function definitionParam(v: unknown): string {
  const body = str(v);
  if (body.length > 6 * 1024 * 1024) throw bad("A definition can be up to 6 MB.");
  return check(body, definitionError(body));
}

export const apiSettingsParam = (v: unknown) => {
  const x = obj(v);
  const s = {
    name: str(x.name),
    description: str(x.description),
    ipAddressType: oneOf(x.ipAddressType, ["ipv4", "dualstack"] as const, "ipv4"),
    disableDefaultEndpoint: x.disableDefaultEndpoint === true,
  };
  return check(s, apiNameError(s.name) ?? (s.description.length > 1024 ? "A description can have up to 1,024 characters." : null));
};
