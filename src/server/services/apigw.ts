import "server-only";
import {
  CreateApiCommand,
  CreateAuthorizerCommand,
  CreateDeploymentCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
  DeleteApiCommand,
  DeleteAuthorizerCommand,
  DeleteCorsConfigurationCommand,
  DeleteIntegrationCommand,
  DeleteRouteCommand,
  DeleteStageCommand,
  ExportApiCommand,
  GetApiCommand,
  GetApisCommand,
  GetAuthorizersCommand,
  GetDeploymentsCommand,
  GetIntegrationsCommand,
  GetRoutesCommand,
  GetStagesCommand,
  ImportApiCommand,
  ReimportApiCommand,
  TagResourceCommand,
  UntagResourceCommand,
  UpdateApiCommand,
  UpdateAuthorizerCommand,
  UpdateIntegrationCommand,
  UpdateRouteCommand,
  UpdateStageCommand,
  type Api,
  type ApiGatewayV2Client,
  type Integration,
  type Stage,
} from "@aws-sdk/client-apigatewayv2";
import { AddPermissionCommand } from "@aws-sdk/client-lambda";
import { getClient } from "@/server/aws/clients";
import type { Target } from "@/server/services/s3";
import {
  audiences,
  authorizerUri,
  corsOf,
  executeArn,
  functionOfUri,
  identitySources,
  invokeUrl,
  routeKey,
  type ApiDetails,
  type ApiSummary,
  type AuthorizerDetails,
  type AuthorizerForm,
  type CorsForm,
  type CreateApiForm,
  type DeploymentDetails,
  type IntegrationDetails,
  type IntegrationForm,
  type RouteDetails,
  type StageDetails,
  type StageForm,
  type Tag,
} from "@/lib/apigw";

const gw = (t: Target): Promise<ApiGatewayV2Client> => getClient("apigatewayv2", t.port, t.region);
const iso = (d?: Date) => d?.toISOString();
const apiArn = (t: Target, id: string) => `arn:aws:apigateway:${t.region}::/apis/${id}`;

async function all<T>(page: (token?: string) => Promise<{ Items?: T[]; NextToken?: string }>): Promise<T[]> {
  const out: T[] = [];
  let token: string | undefined;
  do {
    const r = await page(token);
    out.push(...(r.Items ?? []));
    token = r.NextToken;
  } while (token);
  return out;
}

function summary(a: Partial<Api>): ApiSummary {
  return {
    id: a.ApiId!,
    name: a.Name ?? "",
    description: a.Description ?? "",
    protocol: a.ProtocolType ?? "HTTP",
    endpoint: a.ApiEndpoint ?? "",
    createdAt: iso(a.CreatedDate),
    ipAddressType: a.IpAddressType ?? "ipv4",
    disableDefaultEndpoint: !!a.DisableExecuteApiEndpoint,
  };
}

export async function listApis(t: Target): Promise<ApiSummary[]> {
  const client = await gw(t);
  const apis = await all((NextToken) => client.send(new GetApisCommand({ NextToken })));
  return apis.map(summary).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getApi(t: Target, id: string): Promise<ApiDetails> {
  const a = await (await gw(t)).send(new GetApiCommand({ ApiId: id }));
  const c = a.CorsConfiguration;
  return {
    ...summary(a),
    cors: c
      ? {
          allowOrigins: c.AllowOrigins ?? [],
          allowHeaders: c.AllowHeaders ?? [],
          allowMethods: c.AllowMethods ?? [],
          exposeHeaders: c.ExposeHeaders ?? [],
          maxAge: c.MaxAge,
          allowCredentials: !!c.AllowCredentials,
        }
      : undefined,
    tags: Object.entries(a.Tags ?? {}).map(([key, value]) => ({ key, value })),
  };
}

export async function updateApi(t: Target, id: string, input: { name: string; description: string; ipAddressType: string; disableDefaultEndpoint: boolean }) {
  await (await gw(t)).send(
    new UpdateApiCommand({ ApiId: id, Name: input.name, Description: input.description, IpAddressType: input.ipAddressType as "ipv4", DisableExecuteApiEndpoint: input.disableDefaultEndpoint }),
  );
}

export async function deleteApi(t: Target, id: string) {
  await (await gw(t)).send(new DeleteApiCommand({ ApiId: id }));
}

export async function setApiTags(t: Target, id: string, tags: Tag[]) {
  const client = await gw(t);
  const current = (await getApi(t, id)).tags;
  const removed = current.filter((c) => !tags.some((x) => x.key === c.key)).map((c) => c.key);
  if (removed.length) await client.send(new UntagResourceCommand({ ResourceArn: apiArn(t, id), TagKeys: removed }));
  if (tags.length) await client.send(new TagResourceCommand({ ResourceArn: apiArn(t, id), Tags: Object.fromEntries(tags.map((x) => [x.key, x.value])) }));
}

export async function setCors(t: Target, id: string, f: CorsForm | null) {
  const client = await gw(t);
  if (!f) {
    await client.send(new DeleteCorsConfigurationCommand({ ApiId: id }));
    return;
  }
  const c = corsOf(f);
  await client.send(
    new UpdateApiCommand({
      ApiId: id,
      CorsConfiguration: {
        AllowOrigins: c.allowOrigins,
        AllowHeaders: c.allowHeaders,
        AllowMethods: c.allowMethods,
        ExposeHeaders: c.exposeHeaders,
        MaxAge: c.maxAge,
        AllowCredentials: c.allowCredentials,
      },
    }),
  );
}

/** "Grant API Gateway permission to invoke your Lambda function": a statement on the function for this API. */
async function allowInvoke(t: Target, functionArn: string, apiId: string, sid: string, sourceArn: string) {
  const lambda = await getClient("lambda", t.port, t.region);
  try {
    await lambda.send(new AddPermissionCommand({ FunctionName: functionArn, StatementId: sid, Action: "lambda:InvokeFunction", Principal: "apigateway.amazonaws.com", SourceArn: sourceArn }));
  } catch (e) {
    if ((e as Error).name !== "ResourceConflictException") throw e;
  }
}

// ---------- Integrations ----------

function integration(i: Integration): IntegrationDetails {
  const kind = i.IntegrationType === "AWS_PROXY" && i.IntegrationUri?.startsWith("arn:aws:lambda:") ? "lambda" : i.IntegrationType === "HTTP_PROXY" ? "http" : "other";
  return {
    id: i.IntegrationId!,
    type: i.IntegrationType ?? "",
    kind,
    uri: i.IntegrationUri ?? "",
    method: kind === "http" ? i.IntegrationMethod : undefined,
    payloadVersion: i.PayloadFormatVersion ?? "2.0",
    timeoutMs: i.TimeoutInMillis ?? 30000,
    description: i.Description ?? "",
  };
}

export async function listIntegrations(t: Target, apiId: string): Promise<IntegrationDetails[]> {
  const client = await gw(t);
  return (await all((NextToken) => client.send(new GetIntegrationsCommand({ ApiId: apiId, NextToken })))).map(integration);
}

function integrationInput(f: IntegrationForm) {
  return f.kind === "lambda"
    ? { IntegrationType: "AWS_PROXY" as const, IntegrationUri: f.functionArn, PayloadFormatVersion: f.payloadVersion, IntegrationMethod: "POST" }
    : { IntegrationType: "HTTP_PROXY" as const, IntegrationUri: f.url, IntegrationMethod: f.method, PayloadFormatVersion: "1.0" };
}

export async function createIntegration(t: Target, apiId: string, f: IntegrationForm): Promise<string> {
  const r = await (await gw(t)).send(new CreateIntegrationCommand({ ApiId: apiId, ...integrationInput(f), TimeoutInMillis: Number(f.timeoutMs), Description: f.description || undefined }));
  if (f.kind === "lambda" && f.grantPermission) await allowInvoke(t, f.functionArn, apiId, `apigateway-${apiId}-${r.IntegrationId}`, `${executeArn(t.region, apiId)}/*/*`);
  return r.IntegrationId!;
}

export async function updateIntegration(t: Target, apiId: string, id: string, f: IntegrationForm) {
  await (await gw(t)).send(new UpdateIntegrationCommand({ ApiId: apiId, IntegrationId: id, ...integrationInput(f), TimeoutInMillis: Number(f.timeoutMs), Description: f.description }));
  if (f.kind === "lambda" && f.grantPermission) await allowInvoke(t, f.functionArn, apiId, `apigateway-${apiId}-${id}`, `${executeArn(t.region, apiId)}/*/*`);
}

export async function deleteIntegration(t: Target, apiId: string, id: string) {
  await (await gw(t)).send(new DeleteIntegrationCommand({ ApiId: apiId, IntegrationId: id }));
}

// ---------- Routes ----------

export async function listRoutes(t: Target, apiId: string): Promise<RouteDetails[]> {
  const client = await gw(t);
  const routes = await all((NextToken) => client.send(new GetRoutesCommand({ ApiId: apiId, NextToken })));
  return routes
    .map((r) => ({
      id: r.RouteId!,
      key: r.RouteKey!,
      target: r.Target,
      integrationId: r.Target?.startsWith("integrations/") ? r.Target.slice("integrations/".length) : undefined,
      authorizationType: r.AuthorizationType ?? "NONE",
      authorizerId: r.AuthorizerId,
    }))
    .sort((a, b) => a.key.split(" ").pop()!.localeCompare(b.key.split(" ").pop()!) || a.key.localeCompare(b.key));
}

export async function createRoute(t: Target, apiId: string, method: string, path: string) {
  const r = await (await gw(t)).send(new CreateRouteCommand({ ApiId: apiId, RouteKey: routeKey(method, path) }));
  return { id: r.RouteId };
}

export async function updateRoute(t: Target, apiId: string, id: string, input: { method?: string; path?: string; integrationId?: string | null; authorizerId?: string | null; authorizerType?: string }) {
  await (await gw(t)).send(
    new UpdateRouteCommand({
      ApiId: apiId,
      RouteId: id,
      RouteKey: input.method && input.path ? routeKey(input.method, input.path) : undefined,
      Target: input.integrationId === undefined ? undefined : input.integrationId ? `integrations/${input.integrationId}` : "",
      AuthorizationType: input.authorizerId === undefined ? undefined : input.authorizerId ? (input.authorizerType === "JWT" ? "JWT" : "CUSTOM") : "NONE",
      AuthorizerId: input.authorizerId === undefined ? undefined : (input.authorizerId ?? ""),
    }),
  );
}

export async function deleteRoute(t: Target, apiId: string, id: string) {
  await (await gw(t)).send(new DeleteRouteCommand({ ApiId: apiId, RouteId: id }));
}

// ---------- Authorizers ----------

export async function listAuthorizers(t: Target, apiId: string): Promise<AuthorizerDetails[]> {
  const client = await gw(t);
  const items = await all((NextToken) => client.send(new GetAuthorizersCommand({ ApiId: apiId, NextToken })));
  return items.map((a) => ({
    id: a.AuthorizerId!,
    name: a.Name ?? "",
    type: a.AuthorizerType ?? "JWT",
    identitySource: a.IdentitySource ?? [],
    issuer: a.JwtConfiguration?.Issuer,
    audience: a.JwtConfiguration?.Audience ?? [],
    functionArn: a.AuthorizerUri ? functionOfUri(a.AuthorizerUri) : undefined,
    payloadVersion: a.AuthorizerPayloadFormatVersion,
    simpleResponses: !!a.EnableSimpleResponses,
    ttlSeconds: a.AuthorizerResultTtlInSeconds,
  }));
}

function authorizerInput(t: Target, f: AuthorizerForm) {
  return f.type === "JWT"
    ? { AuthorizerType: "JWT" as const, Name: f.name, IdentitySource: identitySources(f), JwtConfiguration: { Issuer: f.issuer, Audience: audiences(f) } }
    : {
        AuthorizerType: "REQUEST" as const,
        Name: f.name,
        IdentitySource: identitySources(f),
        AuthorizerUri: authorizerUri(t.region, f.functionArn),
        AuthorizerPayloadFormatVersion: f.payloadVersion,
        EnableSimpleResponses: f.payloadVersion === "2.0" ? f.simpleResponses : undefined,
        AuthorizerResultTtlInSeconds: Number(f.ttlSeconds),
      };
}

export async function createAuthorizer(t: Target, apiId: string, f: AuthorizerForm) {
  const r = await (await gw(t)).send(new CreateAuthorizerCommand({ ApiId: apiId, ...authorizerInput(t, f) }));
  if (f.type === "REQUEST" && f.grantPermission) await allowInvoke(t, f.functionArn, apiId, `apigateway-${apiId}-authorizer-${r.AuthorizerId}`, `${executeArn(t.region, apiId)}/authorizers/${r.AuthorizerId}`);
  return { id: r.AuthorizerId };
}

export async function updateAuthorizer(t: Target, apiId: string, id: string, f: AuthorizerForm) {
  await (await gw(t)).send(new UpdateAuthorizerCommand({ ApiId: apiId, AuthorizerId: id, ...authorizerInput(t, f) }));
  if (f.type === "REQUEST" && f.grantPermission) await allowInvoke(t, f.functionArn, apiId, `apigateway-${apiId}-authorizer-${id}`, `${executeArn(t.region, apiId)}/authorizers/${id}`);
}

export async function deleteAuthorizer(t: Target, apiId: string, id: string) {
  await (await gw(t)).send(new DeleteAuthorizerCommand({ ApiId: apiId, AuthorizerId: id }));
}

// ---------- Stages and deployments ----------

function stage(s: Stage, endpoint: string): StageDetails {
  return {
    name: s.StageName!,
    description: s.Description ?? "",
    autoDeploy: !!s.AutoDeploy,
    deploymentId: s.DeploymentId,
    lastStatus: s.LastDeploymentStatusMessage,
    createdAt: iso(s.CreatedDate),
    updatedAt: iso(s.LastUpdatedDate),
    variables: s.StageVariables ?? {},
    burstLimit: s.DefaultRouteSettings?.ThrottlingBurstLimit,
    rateLimit: s.DefaultRouteSettings?.ThrottlingRateLimit,
    logArn: s.AccessLogSettings?.DestinationArn,
    logFormat: s.AccessLogSettings?.Format,
    invokeUrl: invokeUrl(endpoint, s.StageName!),
  };
}

export async function listStages(t: Target, apiId: string): Promise<StageDetails[]> {
  const client = await gw(t);
  const [items, api] = await Promise.all([all((NextToken) => client.send(new GetStagesCommand({ ApiId: apiId, NextToken }))), client.send(new GetApiCommand({ ApiId: apiId }))]);
  return items.map((s) => stage(s, api.ApiEndpoint ?? "")).sort((a, b) => (a.name === "$default" ? -1 : b.name === "$default" ? 1 : a.name.localeCompare(b.name)));
}

function stageInput(f: StageForm) {
  return {
    Description: f.description,
    AutoDeploy: f.autoDeploy,
    StageVariables: Object.fromEntries(f.variables.map((v) => [v.key, v.value])),
    DefaultRouteSettings: {
      ThrottlingBurstLimit: f.burstLimit.trim() ? Number(f.burstLimit) : undefined,
      ThrottlingRateLimit: f.rateLimit.trim() ? Number(f.rateLimit) : undefined,
    },
    AccessLogSettings: f.logging ? { DestinationArn: f.logArn.replace(/:\*$/, ""), Format: f.logFormat } : undefined,
  };
}

export async function createStage(t: Target, apiId: string, f: StageForm) {
  await (await gw(t)).send(new CreateStageCommand({ ApiId: apiId, StageName: f.name, ...stageInput(f) }));
}

export async function updateStage(t: Target, apiId: string, name: string, f: StageForm, hadLogging: boolean) {
  const input = stageInput(f);
  await (await gw(t)).send(
    new UpdateStageCommand({
      ApiId: apiId,
      StageName: name,
      ...input,
      // Turning access logging off sends empty settings.
      AccessLogSettings: input.AccessLogSettings ?? (hadLogging ? {} : undefined),
    }),
  );
}

export async function deleteStage(t: Target, apiId: string, name: string) {
  await (await gw(t)).send(new DeleteStageCommand({ ApiId: apiId, StageName: name }));
}

export async function deploy(t: Target, apiId: string, stageName: string, description: string) {
  const r = await (await gw(t)).send(new CreateDeploymentCommand({ ApiId: apiId, StageName: stageName, Description: description || undefined }));
  return { id: r.DeploymentId };
}

export async function listDeployments(t: Target, apiId: string): Promise<DeploymentDetails[]> {
  const client = await gw(t);
  const items = await all((NextToken) => client.send(new GetDeploymentsCommand({ ApiId: apiId, NextToken })));
  return items
    .map((d) => ({ id: d.DeploymentId!, status: d.DeploymentStatus ?? "", description: d.Description ?? "", autoDeployed: !!d.AutoDeployed, createdAt: iso(d.CreatedDate) }))
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

// ---------- Create, import, export ----------

/** The console's Create API wizard: the API, its integrations, routes and stages. */
export async function createApi(t: Target, f: CreateApiForm) {
  const client = await gw(t);
  const api = await client.send(new CreateApiCommand({ Name: f.name, ProtocolType: "HTTP", IpAddressType: f.ipAddressType }));
  const apiId = api.ApiId!;
  const ids: Record<string, string> = {};
  for (const i of f.integrations) ids[i.key] = await createIntegration(t, apiId, i);
  for (const r of f.routes) await client.send(new CreateRouteCommand({ ApiId: apiId, RouteKey: routeKey(r.method, r.path), Target: `integrations/${ids[r.target]}` }));
  for (const s of f.stages) await client.send(new CreateStageCommand({ ApiId: apiId, StageName: s.name, AutoDeploy: s.autoDeploy }));
  return { id: apiId };
}

export async function importApi(t: Target, body: string, failOnWarnings: boolean) {
  const r = await (await gw(t)).send(new ImportApiCommand({ Body: body, FailOnWarnings: failOnWarnings }));
  return { id: r.ApiId! };
}

export async function reimportApi(t: Target, id: string, body: string, failOnWarnings: boolean) {
  await (await gw(t)).send(new ReimportApiCommand({ ApiId: id, Body: body, FailOnWarnings: failOnWarnings }));
}

export async function exportApi(t: Target, id: string, input: { format: "JSON" | "YAML"; stage?: string; extensions: boolean }) {
  const r = await (await gw(t)).send(
    new ExportApiCommand({ ApiId: id, OutputType: input.format, Specification: "OAS30", StageName: input.stage || undefined, IncludeExtensions: input.extensions }),
  );
  return new TextDecoder().decode(r.body);
}
