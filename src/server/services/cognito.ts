import "server-only";
import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminDeleteUserCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminListGroupsForUserCommand,
  AdminRemoveUserFromGroupCommand,
  AdminResetUserPasswordCommand,
  AdminSetUserPasswordCommand,
  CreateGroupCommand,
  CreateResourceServerCommand,
  CreateUserPoolClientCommand,
  CreateUserPoolCommand,
  CreateUserPoolDomainCommand,
  DeleteGroupCommand,
  DeleteResourceServerCommand,
  DeleteUserPoolClientCommand,
  DeleteUserPoolCommand,
  DeleteUserPoolDomainCommand,
  DescribeUserPoolClientCommand,
  DescribeUserPoolCommand,
  GetUserCommand,
  InitiateAuthCommand,
  ListGroupsCommand,
  ListResourceServersCommand,
  ListTagsForResourceCommand,
  ListUserPoolClientsCommand,
  ListUserPoolsCommand,
  ListUsersCommand,
  TagResourceCommand,
  UntagResourceCommand,
  type AuthFlowType,
  type ExplicitAuthFlowsType,
  type OAuthFlowType,
  type UserType,
} from "@aws-sdk/client-cognito-identity-provider";
import {
  CreateIdentityPoolCommand,
  DeleteIdentityPoolCommand,
  DescribeIdentityPoolCommand,
  GetCredentialsForIdentityCommand,
  GetIdCommand,
  GetIdentityPoolRolesCommand,
  ListIdentitiesCommand,
  ListIdentityPoolsCommand,
  ListTagsForResourceCommand as ListIdentityTagsCommand,
  SetIdentityPoolRolesCommand,
  TagResourceCommand as TagIdentityCommand,
  UntagResourceCommand as UntagIdentityCommand,
  UpdateIdentityPoolCommand,
} from "@aws-sdk/client-cognito-identity";
import { CreateRoleCommand, GetRoleCommand } from "@aws-sdk/client-iam";
import { GetMetricDataCommand } from "@aws-sdk/client-cloudwatch";
import {
  decodeJwt,
  identityPoolTrustPolicy,
  issuerFor,
  providerNameFor,
  type CognitoGroupItem,
  type CognitoUserItem,
  type CredentialsResult,
  type IdentityPoolDetails,
  type IdentityPoolSummary,
  type ResourceServerItem,
  type SignInResult,
  type TagPair,
  type UserPoolClientItem,
  type UserPoolDetails,
  type UserPoolSummary,
} from "@/lib/cognito";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";

type Target = { port: number; region: string };
const idp = (t: Target) => getClient("cognito", t.port, t.region);
const ident = (t: Target) => getClient("cognitoIdentity", t.port, t.region);
const iso = (d?: Date) => (d ? d.toISOString() : undefined);

// ---------- User pools ----------

export async function countUserPools(t: Target): Promise<number> {
  return (await listUserPools(t)).length;
}

export async function listUserPools(t: Target): Promise<UserPoolSummary[]> {
  const client = await idp(t);
  const out: UserPoolSummary[] = [];
  let token: string | undefined;
  do {
    const r = await client.send(new ListUserPoolsCommand({ MaxResults: 60, ...(token ? { NextToken: token } : {}) }));
    for (const p of r.UserPools ?? []) {
      out.push({ id: p.Id ?? "", name: p.Name ?? "", status: p.Status ?? "Active", createdAt: iso(p.CreationDate) });
    }
    token = r.NextToken;
  } while (token);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function toClientItem(c: {
  ClientId?: string;
  ClientName?: string;
  ClientSecret?: string;
  ExplicitAuthFlows?: string[];
  AllowedOAuthFlows?: string[];
  AllowedOAuthScopes?: string[];
  CallbackURLs?: string[];
}): UserPoolClientItem {
  return {
    clientId: c.ClientId ?? "",
    clientName: c.ClientName ?? "",
    hasSecret: Boolean(c.ClientSecret),
    authFlows: c.ExplicitAuthFlows ?? [],
    oauthFlows: c.AllowedOAuthFlows ?? [],
    oauthScopes: c.AllowedOAuthScopes ?? [],
    callbackUrls: c.CallbackURLs ?? [],
  };
}

async function readIdpTags(t: Target, arn: string): Promise<TagPair[]> {
  try {
    const r = await (await idp(t)).send(new ListTagsForResourceCommand({ ResourceArn: arn }));
    return Object.entries(r.Tags ?? {})
      .map(([key, value]) => ({ key, value }))
      .sort((a, b) => a.key.localeCompare(b.key));
  } catch {
    return [];
  }
}

export async function getUserPool(t: Target, id: string): Promise<UserPoolDetails> {
  const client = await idp(t);
  let res;
  try {
    res = await client.send(new DescribeUserPoolCommand({ UserPoolId: id }));
  } catch (err) {
    if ((err as { name?: string }).name === "ResourceNotFoundException") {
      throw new HttpError(404, "ResourceNotFoundException", `User pool '${id}' not found.`);
    }
    throw err;
  }
  const p = res.UserPool;
  if (!p) throw new HttpError(404, "ResourceNotFoundException", `User pool '${id}' not found.`);

  const [clientsRes, rsRes] = await Promise.all([
    client.send(new ListUserPoolClientsCommand({ UserPoolId: id, MaxResults: 60 })).catch(() => null),
    client.send(new ListResourceServersCommand({ UserPoolId: id, MaxResults: 50 })).catch(() => null),
  ]);
  const clients = await Promise.all(
    (clientsRes?.UserPoolClients ?? []).map(async (c) => {
      const d = await client
        .send(new DescribeUserPoolClientCommand({ UserPoolId: id, ClientId: c.ClientId! }))
        .catch(() => null);
      return toClientItem(d?.UserPoolClient ?? { ClientId: c.ClientId, ClientName: c.ClientName });
    }),
  );
  const resourceServers: ResourceServerItem[] = (rsRes?.ResourceServers ?? []).map((r) => ({
    identifier: r.Identifier ?? "",
    name: r.Name ?? "",
    scopes: (r.Scopes ?? []).map((s) => ({ name: s.ScopeName ?? "", description: s.ScopeDescription ?? "" })),
  }));

  return {
    id: p.Id ?? id,
    name: p.Name ?? "",
    status: p.Status ?? "Active",
    createdAt: iso(p.CreationDate),
    arn: p.Arn ?? "",
    issuer: issuerFor(t.port, id),
    jwksUrl: `${issuerFor(t.port, id)}/.well-known/jwks.json`,
    domain: p.Domain || undefined,
    autoVerifiedAttributes: p.AutoVerifiedAttributes ?? [],
    mfa: p.MfaConfiguration ?? "OFF",
    estimatedUsers: p.EstimatedNumberOfUsers ?? 0,
    clients,
    resourceServers,
    tags: await readIdpTags(t, p.Arn ?? ""),
  };
}

export async function createUserPool(
  t: Target,
  input: { name: string; autoVerifyEmail: boolean; tags: TagPair[] },
): Promise<{ id: string }> {
  const client = await idp(t);
  const r = await client.send(
    new CreateUserPoolCommand({
      PoolName: input.name.trim(),
      ...(input.autoVerifyEmail ? { AutoVerifiedAttributes: ["email"] } : {}),
      ...(input.tags.length ? { UserPoolTags: Object.fromEntries(input.tags.map((x) => [x.key, x.value])) } : {}),
    }),
  );
  return { id: r.UserPool?.Id ?? "" };
}

export async function updateUserPool(
  t: Target,
  input:
    | { id: string; kind: "tags"; tags: TagPair[] }
    | { id: string; kind: "create-domain"; domain: string }
    | { id: string; kind: "delete-domain"; domain: string },
) {
  const client = await idp(t);
  if (input.kind === "create-domain") {
    await client.send(new CreateUserPoolDomainCommand({ UserPoolId: input.id, Domain: input.domain.trim() }));
    return;
  }
  if (input.kind === "delete-domain") {
    await client.send(new DeleteUserPoolDomainCommand({ UserPoolId: input.id, Domain: input.domain }));
    return;
  }
  const arn = (await client.send(new DescribeUserPoolCommand({ UserPoolId: input.id }))).UserPool?.Arn ?? "";
  const current = await readIdpTags(t, arn);
  const keep = new Set(input.tags.map((x) => x.key));
  const remove = current.map((x) => x.key).filter((k) => !keep.has(k));
  if (remove.length) await client.send(new UntagResourceCommand({ ResourceArn: arn, TagKeys: remove }));
  if (input.tags.length) {
    await client.send(
      new TagResourceCommand({ ResourceArn: arn, Tags: Object.fromEntries(input.tags.map((x) => [x.key, x.value])) }),
    );
  }
}

export async function deleteUserPool(t: Target, id: string) {
  const client = await idp(t);
  const p = await client.send(new DescribeUserPoolCommand({ UserPoolId: id })).catch(() => null);
  if (p?.UserPool?.Domain) {
    await client
      .send(new DeleteUserPoolDomainCommand({ UserPoolId: id, Domain: p.UserPool.Domain }))
      .catch(() => undefined);
  }
  await client.send(new DeleteUserPoolCommand({ UserPoolId: id }));
}

// ---------- App clients ----------

export async function createUserPoolClient(
  t: Target,
  input: {
    poolId: string;
    name: string;
    generateSecret: boolean;
    authFlows: string[];
    oauthFlows: string[];
    oauthScopes: string[];
    callbackUrls: string[];
  },
): Promise<UserPoolClientItem> {
  const client = await idp(t);
  const oauth = input.oauthFlows.length > 0;
  const r = await client.send(
    new CreateUserPoolClientCommand({
      UserPoolId: input.poolId,
      ClientName: input.name.trim(),
      GenerateSecret: input.generateSecret,
      ExplicitAuthFlows: input.authFlows as ExplicitAuthFlowsType[],
      ...(oauth
        ? {
            AllowedOAuthFlows: input.oauthFlows as OAuthFlowType[],
            AllowedOAuthScopes: input.oauthScopes,
            AllowedOAuthFlowsUserPoolClient: true,
            ...(input.callbackUrls.length ? { CallbackURLs: input.callbackUrls } : {}),
          }
        : {}),
    }),
  );
  return toClientItem(r.UserPoolClient ?? {});
}

export async function deleteUserPoolClient(t: Target, poolId: string, clientId: string) {
  await (await idp(t)).send(new DeleteUserPoolClientCommand({ UserPoolId: poolId, ClientId: clientId }));
}

// ---------- Resource servers ----------

export async function createResourceServer(
  t: Target,
  input: { poolId: string; identifier: string; name: string; scopes: { name: string; description: string }[] },
) {
  await (await idp(t)).send(
    new CreateResourceServerCommand({
      UserPoolId: input.poolId,
      Identifier: input.identifier.trim(),
      Name: input.name.trim(),
      Scopes: input.scopes.map((s) => ({ ScopeName: s.name, ScopeDescription: s.description || s.name })),
    }),
  );
}

export async function deleteResourceServer(t: Target, poolId: string, identifier: string) {
  await (await idp(t)).send(new DeleteResourceServerCommand({ UserPoolId: poolId, Identifier: identifier }));
}

// ---------- Users & groups ----------

function toUser(u: UserType, groups: string[] = []): CognitoUserItem {
  const attr = (n: string) => u.Attributes?.find((a) => a.Name === n)?.Value;
  return {
    username: u.Username ?? "",
    status: u.UserStatus ?? "UNKNOWN",
    enabled: u.Enabled !== false,
    email: attr("email"),
    sub: attr("sub"),
    createdAt: iso(u.UserCreateDate),
    groups,
  };
}

export async function listUsers(t: Target, poolId: string): Promise<CognitoUserItem[]> {
  const client = await idp(t);
  const out: UserType[] = [];
  let token: string | undefined;
  do {
    const r = await client.send(new ListUsersCommand({ UserPoolId: poolId, Limit: 60, ...(token ? { PaginationToken: token } : {}) }));
    out.push(...(r.Users ?? []));
    token = r.PaginationToken;
  } while (token);
  return Promise.all(
    out.map(async (u) => {
      const g = await client
        .send(new AdminListGroupsForUserCommand({ UserPoolId: poolId, Username: u.Username! }))
        .catch(() => null);
      return toUser(u, (g?.Groups ?? []).map((x) => x.GroupName ?? ""));
    }),
  );
}

export async function createUser(
  t: Target,
  input: { poolId: string; username: string; email?: string; password?: string },
) {
  const client = await idp(t);
  await client.send(
    new AdminCreateUserCommand({
      UserPoolId: input.poolId,
      Username: input.username.trim(),
      MessageAction: "SUPPRESS",
      UserAttributes: input.email
        ? [
            { Name: "email", Value: input.email },
            { Name: "email_verified", Value: "true" },
          ]
        : [],
    }),
  );
  if (input.password) {
    await client.send(
      new AdminSetUserPasswordCommand({
        UserPoolId: input.poolId,
        Username: input.username.trim(),
        Password: input.password,
        Permanent: true,
      }),
    );
  }
}

export async function updateUser(
  t: Target,
  input:
    | { poolId: string; username: string; kind: "enable" | "disable" | "reset-password" | "delete" }
    | { poolId: string; username: string; kind: "set-password"; password: string }
    | { poolId: string; username: string; kind: "add-group" | "remove-group"; group: string },
) {
  const client = await idp(t);
  const base = { UserPoolId: input.poolId, Username: input.username };
  if (input.kind === "enable") await client.send(new AdminEnableUserCommand(base));
  else if (input.kind === "disable") await client.send(new AdminDisableUserCommand(base));
  else if (input.kind === "reset-password") await client.send(new AdminResetUserPasswordCommand(base));
  else if (input.kind === "delete") await client.send(new AdminDeleteUserCommand(base));
  else if (input.kind === "set-password") {
    await client.send(new AdminSetUserPasswordCommand({ ...base, Password: input.password, Permanent: true }));
  } else if (input.kind === "add-group") {
    await client.send(new AdminAddUserToGroupCommand({ ...base, GroupName: input.group }));
  } else if (input.kind === "remove-group") {
    await client.send(new AdminRemoveUserFromGroupCommand({ ...base, GroupName: input.group }));
  }
}

export async function listGroups(t: Target, poolId: string): Promise<CognitoGroupItem[]> {
  const r = await (await idp(t)).send(new ListGroupsCommand({ UserPoolId: poolId, Limit: 60 }));
  return (r.Groups ?? []).map((g) => ({
    name: g.GroupName ?? "",
    description: g.Description ?? "",
    precedence: g.Precedence,
  }));
}

export async function createGroup(
  t: Target,
  input: { poolId: string; name: string; description?: string; precedence?: number },
) {
  await (await idp(t)).send(
    new CreateGroupCommand({
      UserPoolId: input.poolId,
      GroupName: input.name.trim(),
      Description: input.description,
      ...(input.precedence !== undefined ? { Precedence: input.precedence } : {}),
    }),
  );
}

export async function deleteGroup(t: Target, poolId: string, name: string) {
  await (await idp(t)).send(new DeleteGroupCommand({ UserPoolId: poolId, GroupName: name }));
}

// ---------- Live sign-in tester ----------

export async function testSignIn(
  t: Target,
  input: { clientId: string; username: string; password: string },
): Promise<SignInResult> {
  const client = await idp(t);
  const r = await client.send(
    new InitiateAuthCommand({
      ClientId: input.clientId,
      AuthFlow: "USER_PASSWORD_AUTH" as AuthFlowType,
      AuthParameters: { USERNAME: input.username, PASSWORD: input.password },
    }),
  );
  if (r.ChallengeName) return { challenge: r.ChallengeName };
  const a = r.AuthenticationResult;
  if (!a?.IdToken || !a.AccessToken) throw new HttpError(502, "AuthFailed", "No tokens were returned.");
  if (a.AccessToken) await client.send(new GetUserCommand({ AccessToken: a.AccessToken })).catch(() => undefined);
  return {
    idToken: a.IdToken,
    accessToken: a.AccessToken,
    refreshToken: a.RefreshToken,
    expiresIn: a.ExpiresIn,
    idClaims: decodeJwt(a.IdToken)?.claims,
    accessClaims: decodeJwt(a.AccessToken)?.claims,
  };
}

export async function getPoolMetrics(t: Target, poolId: string, clientId?: string) {
  const cw = await getClient("cloudwatch", t.port, t.region);
  const now = new Date();
  const names = ["SignInSuccesses", "SignUpSuccesses", "TokenRefreshSuccesses", "FederationSuccesses"];
  const dims = [
    { Name: "UserPool", Value: poolId },
    ...(clientId ? [{ Name: "UserPoolClient", Value: clientId }] : []),
  ];
  const res = await cw
    .send(
      new GetMetricDataCommand({
        StartTime: new Date(now.getTime() - 3_600_000),
        EndTime: now,
        MetricDataQueries: names.map((n, i) => ({
          Id: `m${i}`,
          MetricStat: { Metric: { Namespace: "AWS/Cognito", MetricName: n, Dimensions: dims }, Period: 60, Stat: "Sum" },
        })),
      }),
    )
    .catch(() => null);
  return names.map((n, i) => {
    const r = res?.MetricDataResults?.find((x) => x.Id === `m${i}`);
    return {
      id: n,
      label: n,
      timestamps: (r?.Timestamps ?? []).map((d) => d.toISOString()),
      values: r?.Values ?? [],
    };
  });
}

// ---------- Identity pools ----------

export async function countIdentityPools(t: Target): Promise<number> {
  return (await listIdentityPools(t)).length;
}

export async function listIdentityPools(t: Target): Promise<IdentityPoolSummary[]> {
  const r = await (await ident(t)).send(new ListIdentityPoolsCommand({ MaxResults: 60 }));
  return (r.IdentityPools ?? [])
    .map((p) => ({ id: p.IdentityPoolId ?? "", name: p.IdentityPoolName ?? "" }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getIdentityPool(t: Target, id: string): Promise<IdentityPoolDetails> {
  const client = await ident(t);
  let p;
  try {
    p = await client.send(new DescribeIdentityPoolCommand({ IdentityPoolId: id }));
  } catch (err) {
    if ((err as { name?: string }).name === "ResourceNotFoundException") {
      throw new HttpError(404, "ResourceNotFoundException", `Identity pool '${id}' not found.`);
    }
    throw err;
  }
  const [roles, ids, tags] = await Promise.all([
    client.send(new GetIdentityPoolRolesCommand({ IdentityPoolId: id })).catch(() => null),
    client.send(new ListIdentitiesCommand({ IdentityPoolId: id, MaxResults: 60 })).catch(() => null),
    client
      .send(
        new ListIdentityTagsCommand({
          ResourceArn: `arn:aws:cognito-identity:${t.region}:000000000000:identitypool/${id}`,
        }),
      )
      .catch(() => null),
  ]);
  return {
    id: p.IdentityPoolId ?? id,
    name: p.IdentityPoolName ?? "",
    allowUnauthenticated: Boolean(p.AllowUnauthenticatedIdentities),
    providers: (p.CognitoIdentityProviders ?? []).map((x) => ({
      providerName: x.ProviderName ?? "",
      clientId: x.ClientId ?? "",
    })),
    authenticatedRoleArn: roles?.Roles?.authenticated,
    unauthenticatedRoleArn: roles?.Roles?.unauthenticated,
    identities: (ids?.Identities ?? []).map((i) => ({ id: i.IdentityId ?? "", lastModified: iso(i.LastModifiedDate) })),
    tags: Object.entries(tags?.Tags ?? {})
      .map(([key, value]) => ({ key, value }))
      .sort((a, b) => a.key.localeCompare(b.key)),
  };
}

async function ensureRole(t: Target, name: string, trust: object): Promise<string> {
  const iam = await getClient("iam", t.port, t.region);
  const existing = await iam.send(new GetRoleCommand({ RoleName: name })).catch(() => null);
  if (existing?.Role?.Arn) return existing.Role.Arn;
  const r = await iam.send(
    new CreateRoleCommand({ RoleName: name, AssumeRolePolicyDocument: JSON.stringify(trust) }),
  );
  return r.Role?.Arn ?? "";
}

export async function setIdentityPoolRoles(
  t: Target,
  input: { id: string; authenticatedRoleArn?: string; unauthenticatedRoleArn?: string; autoCreate?: boolean },
) {
  let authArn = input.authenticatedRoleArn;
  let unauthArn = input.unauthenticatedRoleArn;
  if (input.autoCreate) {
    const safe = input.id.replace(/[^A-Za-z0-9]/g, "").slice(-12);
    authArn = await ensureRole(t, `Cognito_${safe}_Auth_Role`, identityPoolTrustPolicy(input.id, "authenticated"));
    unauthArn = await ensureRole(t, `Cognito_${safe}_Unauth_Role`, identityPoolTrustPolicy(input.id, "unauthenticated"));
  }
  const roles: Record<string, string> = {};
  if (authArn) roles.authenticated = authArn;
  if (unauthArn) roles.unauthenticated = unauthArn;
  await (await ident(t)).send(new SetIdentityPoolRolesCommand({ IdentityPoolId: input.id, Roles: roles }));
}

export async function createIdentityPool(
  t: Target,
  input: {
    name: string;
    allowUnauthenticated: boolean;
    userPoolId?: string;
    clientId?: string;
    autoCreateRoles: boolean;
    tags: TagPair[];
  },
): Promise<{ id: string }> {
  const client = await ident(t);
  const r = await client.send(
    new CreateIdentityPoolCommand({
      IdentityPoolName: input.name.trim(),
      AllowUnauthenticatedIdentities: input.allowUnauthenticated,
      ...(input.userPoolId && input.clientId
        ? {
            CognitoIdentityProviders: [
              {
                ProviderName: providerNameFor(t.region, input.userPoolId),
                ClientId: input.clientId,
                ServerSideTokenCheck: false,
              },
            ],
          }
        : {}),
      ...(input.tags.length ? { IdentityPoolTags: Object.fromEntries(input.tags.map((x) => [x.key, x.value])) } : {}),
    }),
  );
  const id = r.IdentityPoolId ?? "";
  if (input.autoCreateRoles && id) await setIdentityPoolRoles(t, { id, autoCreate: true });
  return { id };
}

export async function updateIdentityPool(
  t: Target,
  input:
    | { id: string; kind: "tags"; tags: TagPair[] }
    | { id: string; kind: "allow-unauthenticated"; value: boolean },
) {
  const client = await ident(t);
  if (input.kind === "allow-unauthenticated") {
    const cur = await client.send(new DescribeIdentityPoolCommand({ IdentityPoolId: input.id }));
    await client.send(
      new UpdateIdentityPoolCommand({
        IdentityPoolId: input.id,
        IdentityPoolName: cur.IdentityPoolName,
        AllowUnauthenticatedIdentities: input.value,
        CognitoIdentityProviders: cur.CognitoIdentityProviders,
      }),
    );
    return;
  }
  const arn = `arn:aws:cognito-identity:${t.region}:000000000000:identitypool/${input.id}`;
  const cur = await client.send(new ListIdentityTagsCommand({ ResourceArn: arn })).catch(() => null);
  const keep = new Set(input.tags.map((x) => x.key));
  const remove = Object.keys(cur?.Tags ?? {}).filter((k) => !keep.has(k));
  if (remove.length) await client.send(new UntagIdentityCommand({ ResourceArn: arn, TagKeys: remove }));
  if (input.tags.length) {
    await client.send(
      new TagIdentityCommand({ ResourceArn: arn, Tags: Object.fromEntries(input.tags.map((x) => [x.key, x.value])) }),
    );
  }
}

export async function deleteIdentityPool(t: Target, id: string) {
  await (await ident(t)).send(new DeleteIdentityPoolCommand({ IdentityPoolId: id }));
}

/** Gets AWS credentials for a guest identity, or for the user whose ID token is passed. */
export async function testGetCredentials(
  t: Target,
  input: { identityPoolId: string; userPoolId?: string; idToken?: string },
): Promise<CredentialsResult> {
  const client = await ident(t);
  const logins =
    input.idToken && input.userPoolId ? { [providerNameFor(t.region, input.userPoolId)]: input.idToken } : undefined;
  const idRes = await client.send(new GetIdCommand({ IdentityPoolId: input.identityPoolId, ...(logins ? { Logins: logins } : {}) }));
  const identityId = idRes.IdentityId ?? "";
  const creds = await client.send(
    new GetCredentialsForIdentityCommand({ IdentityId: identityId, ...(logins ? { Logins: logins } : {}) }),
  );
  return {
    identityId,
    accessKeyId: creds.Credentials?.AccessKeyId ?? "",
    expiration: iso(creds.Credentials?.Expiration),
    authenticated: Boolean(logins),
  };
}
