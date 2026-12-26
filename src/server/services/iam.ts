import "server-only";
import {
  AddUserToGroupCommand,
  AttachGroupPolicyCommand,
  AttachRolePolicyCommand,
  AttachUserPolicyCommand,
  CreateAccessKeyCommand,
  CreateGroupCommand,
  CreateLoginProfileCommand,
  CreatePolicyCommand,
  CreatePolicyVersionCommand,
  CreateRoleCommand,
  CreateUserCommand,
  DeleteAccessKeyCommand,
  DeleteGroupCommand,
  DeleteGroupPolicyCommand,
  DeleteLoginProfileCommand,
  DeletePolicyCommand,
  DeletePolicyVersionCommand,
  DeleteRoleCommand,
  DeleteRolePermissionsBoundaryCommand,
  DeleteRolePolicyCommand,
  DeleteUserCommand,
  DeleteUserPermissionsBoundaryCommand,
  DeleteUserPolicyCommand,
  DetachGroupPolicyCommand,
  DetachRolePolicyCommand,
  DetachUserPolicyCommand,
  GenerateServiceLastAccessedDetailsCommand,
  GetAccessKeyLastUsedCommand,
  GetAccountSummaryCommand,
  GetGroupCommand,
  GetGroupPolicyCommand,
  GetLoginProfileCommand,
  GetPolicyCommand,
  GetPolicyVersionCommand,
  GetRoleCommand,
  GetRolePolicyCommand,
  GetServiceLastAccessedDetailsCommand,
  GetUserCommand,
  GetUserPolicyCommand,
  ListAccessKeysCommand,
  ListAttachedGroupPoliciesCommand,
  ListAttachedRolePoliciesCommand,
  ListAttachedUserPoliciesCommand,
  ListEntitiesForPolicyCommand,
  ListGroupPoliciesCommand,
  ListGroupsCommand,
  ListGroupsForUserCommand,
  ListInstanceProfilesForRoleCommand,
  AddRoleToInstanceProfileCommand,
  CreateInstanceProfileCommand,
  DeleteInstanceProfileCommand,
  ListInstanceProfilesCommand,
  ListPoliciesCommand,
  ListPolicyTagsCommand,
  ListPolicyVersionsCommand,
  ListRolePoliciesCommand,
  ListRoleTagsCommand,
  ListRolesCommand,
  ListUserPoliciesCommand,
  ListUserTagsCommand,
  ListUsersCommand,
  PutGroupPolicyCommand,
  PutRolePermissionsBoundaryCommand,
  PutRolePolicyCommand,
  PutUserPermissionsBoundaryCommand,
  PutUserPolicyCommand,
  RemoveRoleFromInstanceProfileCommand,
  RemoveUserFromGroupCommand,
  SetDefaultPolicyVersionCommand,
  TagPolicyCommand,
  TagRoleCommand,
  TagUserCommand,
  UntagPolicyCommand,
  UntagRoleCommand,
  UntagUserCommand,
  UpdateAccessKeyCommand,
  UpdateAssumeRolePolicyCommand,
  UpdateLoginProfileCommand,
  UpdateRoleCommand,
  type AttachedPolicy as SdkAttachedPolicy,
  type IAMClient,
  type Tag,
} from "@aws-sdk/client-iam";
import type { PermissionRow, PrincipalKind, TagPair } from "@/lib/iam";
import { getClient } from "@/server/aws/clients";
import { readInstanceFiles } from "@/server/emulator/files";
import { HttpError } from "@/server/http";
import type { Target } from "@/server/services/s3";

const iam = (t: Target): Promise<IAMClient> => getClient("iam", t.port, t.region);
const iso = (d?: Date) => d?.toISOString();
const isAwsManaged = (arn: string) => arn.startsWith("arn:aws:iam::aws:");
const policyType = (arn: string) => (isAwsManaged(arn) ? ("AWS managed" as const) : ("Customer managed" as const));

/** IAM returns policy documents URL-encoded. */
function decodeDocument(document?: string): unknown {
  if (!document) return null;
  try {
    return JSON.parse(decodeURIComponent(document));
  } catch {
    return document;
  }
}

function isNoSuchEntity(error: unknown) {
  const name = (error as { name?: string }).name;
  return name === "NoSuchEntityException" || name === "NoSuchEntity";
}

/** Collects every page of a paginated IAM list call. */
async function all<T>(fetch: (marker?: string) => Promise<{ items?: T[]; marker?: string; truncated?: boolean }>) {
  const out: T[] = [];
  let marker: string | undefined;
  do {
    const page = await fetch(marker);
    out.push(...(page.items ?? []));
    marker = page.truncated ? page.marker : undefined;
  } while (marker);
  return out;
}

const tagsOf = (tags?: Tag[]): TagPair[] => (tags ?? []).map((t) => ({ key: t.Key!, value: t.Value ?? "" }));
const sdkTags = (tags: TagPair[]): Tag[] => tags.map((t) => ({ Key: t.key, Value: t.value }));

// ---------- Account ----------

/** The counts the IAM dashboard shows. */
export async function accountSummary(t: Target) {
  const { SummaryMap = {} } = await (await iam(t)).send(new GetAccountSummaryCommand({}));
  return {
    groups: SummaryMap.Groups ?? 0,
    users: SummaryMap.Users ?? 0,
    roles: SummaryMap.Roles ?? 0,
    policies: SummaryMap.Policies ?? 0,
    providers: SummaryMap.Providers ?? 0,
  };
}

// ---------- Shared by users, groups and roles ----------

async function listAttached(client: IAMClient, kind: PrincipalKind, name: string): Promise<SdkAttachedPolicy[]> {
  return all(async (Marker) => {
    const r =
      kind === "user"
        ? await client.send(new ListAttachedUserPoliciesCommand({ UserName: name, Marker }))
        : kind === "group"
          ? await client.send(new ListAttachedGroupPoliciesCommand({ GroupName: name, Marker }))
          : await client.send(new ListAttachedRolePoliciesCommand({ RoleName: name, Marker }));
    return { items: r.AttachedPolicies, marker: r.Marker, truncated: r.IsTruncated };
  });
}

async function listInlineNames(client: IAMClient, kind: PrincipalKind, name: string): Promise<string[]> {
  return all(async (Marker) => {
    const r =
      kind === "user"
        ? await client.send(new ListUserPoliciesCommand({ UserName: name, Marker }))
        : kind === "group"
          ? await client.send(new ListGroupPoliciesCommand({ GroupName: name, Marker }))
          : await client.send(new ListRolePoliciesCommand({ RoleName: name, Marker }));
    return { items: r.PolicyNames, marker: r.Marker, truncated: r.IsTruncated };
  });
}

async function listGroupsOfUser(client: IAMClient, user: string): Promise<string[]> {
  const groups = await all(async (Marker) => {
    const r = await client.send(new ListGroupsForUserCommand({ UserName: user, Marker }));
    return { items: r.Groups, marker: r.Marker, truncated: r.IsTruncated };
  });
  return groups.map((g) => g.GroupName!);
}

/**
 * The permissions policies of a user, group or role, as the Permissions tab lists them.
 * For users this includes the policies they get through their groups ("Attached via").
 */
export async function listPermissions(t: Target, kind: PrincipalKind, name: string): Promise<PermissionRow[]> {
  const client = await iam(t);
  const own = async (k: PrincipalKind, n: string, via: string): Promise<PermissionRow[]> => {
    const [attached, inline] = await Promise.all([listAttached(client, k, n), listInlineNames(client, k, n)]);
    return [
      ...attached.map((p) => ({ name: p.PolicyName!, arn: p.PolicyArn!, type: policyType(p.PolicyArn!), attachedVia: via })),
      ...inline.map((p) => ({ name: p, type: "Customer inline" as const, attachedVia: via })),
    ];
  };
  const rows = await own(kind, name, "Directly");
  if (kind === "user") {
    for (const group of await listGroupsOfUser(client, name)) rows.push(...(await own("group", group, `Group ${group}`)));
  }
  return rows;
}

export async function setPolicyAttachment(t: Target, kind: PrincipalKind, name: string, arn: string, attach: boolean) {
  const client = await iam(t);
  if (kind === "user") {
    await client.send(
      attach
        ? new AttachUserPolicyCommand({ UserName: name, PolicyArn: arn })
        : new DetachUserPolicyCommand({ UserName: name, PolicyArn: arn }),
    );
  } else if (kind === "group") {
    await client.send(
      attach
        ? new AttachGroupPolicyCommand({ GroupName: name, PolicyArn: arn })
        : new DetachGroupPolicyCommand({ GroupName: name, PolicyArn: arn }),
    );
  } else {
    await client.send(
      attach
        ? new AttachRolePolicyCommand({ RoleName: name, PolicyArn: arn })
        : new DetachRolePolicyCommand({ RoleName: name, PolicyArn: arn }),
    );
  }
}

export async function getInlinePolicy(t: Target, kind: PrincipalKind, name: string, policy: string) {
  const client = await iam(t);
  const r =
    kind === "user"
      ? await client.send(new GetUserPolicyCommand({ UserName: name, PolicyName: policy }))
      : kind === "group"
        ? await client.send(new GetGroupPolicyCommand({ GroupName: name, PolicyName: policy }))
        : await client.send(new GetRolePolicyCommand({ RoleName: name, PolicyName: policy }));
  return { name: policy, document: decodeDocument(r.PolicyDocument) };
}

export async function putInlinePolicy(t: Target, kind: PrincipalKind, name: string, policy: string, document: unknown) {
  const client = await iam(t);
  const PolicyDocument = JSON.stringify(document);
  if (kind === "user") await client.send(new PutUserPolicyCommand({ UserName: name, PolicyName: policy, PolicyDocument }));
  else if (kind === "group") await client.send(new PutGroupPolicyCommand({ GroupName: name, PolicyName: policy, PolicyDocument }));
  else await client.send(new PutRolePolicyCommand({ RoleName: name, PolicyName: policy, PolicyDocument }));
}

export async function deleteInlinePolicy(t: Target, kind: PrincipalKind, name: string, policy: string) {
  const client = await iam(t);
  if (kind === "user") await client.send(new DeleteUserPolicyCommand({ UserName: name, PolicyName: policy }));
  else if (kind === "group") await client.send(new DeleteGroupPolicyCommand({ GroupName: name, PolicyName: policy }));
  else await client.send(new DeleteRolePolicyCommand({ RoleName: name, PolicyName: policy }));
}

export async function setPermissionsBoundary(t: Target, kind: "user" | "role", name: string, arn: string | null) {
  const client = await iam(t);
  if (kind === "user" && arn) await client.send(new PutUserPermissionsBoundaryCommand({ UserName: name, PermissionsBoundary: arn }));
  else if (kind === "user") await client.send(new DeleteUserPermissionsBoundaryCommand({ UserName: name }));
  else if (arn) await client.send(new PutRolePermissionsBoundaryCommand({ RoleName: name, PermissionsBoundary: arn }));
  else await client.send(new DeleteRolePermissionsBoundaryCommand({ RoleName: name }));
}

/** Tags of a user, role or customer managed policy. */
export async function listTags(t: Target, kind: "user" | "role" | "policy", id: string): Promise<TagPair[]> {
  const client = await iam(t);
  const r =
    kind === "user"
      ? await client.send(new ListUserTagsCommand({ UserName: id }))
      : kind === "role"
        ? await client.send(new ListRoleTagsCommand({ RoleName: id }))
        : await client.send(new ListPolicyTagsCommand({ PolicyArn: id }));
  return tagsOf(r.Tags);
}

/** Replaces the tags with `tags`: removes keys that are gone, then sets the rest. */
export async function replaceTags(t: Target, kind: "user" | "role" | "policy", id: string, tags: TagPair[]) {
  const client = await iam(t);
  const current = await listTags(t, kind, id);
  const removed = current.filter((c) => !tags.some((n) => n.key === c.key)).map((c) => c.key);
  if (removed.length) {
    if (kind === "user") await client.send(new UntagUserCommand({ UserName: id, TagKeys: removed }));
    else if (kind === "role") await client.send(new UntagRoleCommand({ RoleName: id, TagKeys: removed }));
    else await client.send(new UntagPolicyCommand({ PolicyArn: id, TagKeys: removed }));
  }
  if (tags.length) {
    if (kind === "user") await client.send(new TagUserCommand({ UserName: id, Tags: sdkTags(tags) }));
    else if (kind === "role") await client.send(new TagRoleCommand({ RoleName: id, Tags: sdkTags(tags) }));
    else await client.send(new TagPolicyCommand({ PolicyArn: id, Tags: sdkTags(tags) }));
  }
}

/** The "Last Accessed" report for a user, group, role or policy. */
export async function lastAccessed(t: Target, arn: string) {
  const client = await iam(t);
  const { JobId } = await client.send(new GenerateServiceLastAccessedDetailsCommand({ Arn: arn }));
  const deadline = Date.now() + 20_000;
  for (;;) {
    const r = await client.send(new GetServiceLastAccessedDetailsCommand({ JobId }));
    if (r.JobStatus !== "IN_PROGRESS") {
      return {
        status: r.JobStatus,
        services: (r.ServicesLastAccessed ?? []).map((s) => ({
          name: s.ServiceName!,
          namespace: s.ServiceNamespace!,
          lastAccessed: iso(s.LastAuthenticated),
          lastAccessedEntity: s.LastAuthenticatedEntity,
        })),
      };
    }
    if (Date.now() > deadline) throw new HttpError(504, "Timeout", "The report took too long to generate.");
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

// ---------- User groups ----------

export async function listGroups(t: Target) {
  const client = await iam(t);
  const groups = await all(async (Marker) => {
    const r = await client.send(new ListGroupsCommand({ Marker }));
    return { items: r.Groups, marker: r.Marker, truncated: r.IsTruncated };
  });
  return Promise.all(
    groups.map(async (g) => {
      const [members, attached, inline] = await Promise.all([
        client.send(new GetGroupCommand({ GroupName: g.GroupName })),
        listAttached(client, "group", g.GroupName!),
        listInlineNames(client, "group", g.GroupName!),
      ]);
      return {
        name: g.GroupName!,
        arn: g.Arn!,
        createdAt: iso(g.CreateDate),
        users: members.Users?.length ?? 0,
        policies: attached.length + inline.length,
      };
    }),
  );
}

export async function getGroup(t: Target, name: string) {
  const client = await iam(t);
  const { Group, Users = [] } = await client.send(new GetGroupCommand({ GroupName: name }));
  return {
    name: Group!.GroupName!,
    arn: Group!.Arn!,
    createdAt: iso(Group!.CreateDate),
    users: Users.map((u) => ({ name: u.UserName!, createdAt: iso(u.CreateDate) })),
  };
}

export async function createGroup(t: Target, input: { name: string; userNames: string[]; policyArns: string[] }) {
  const client = await iam(t);
  await client.send(new CreateGroupCommand({ GroupName: input.name }));
  for (const user of input.userNames) await client.send(new AddUserToGroupCommand({ GroupName: input.name, UserName: user }));
  for (const arn of input.policyArns) await client.send(new AttachGroupPolicyCommand({ GroupName: input.name, PolicyArn: arn }));
}

/** Adds users to a group or removes them; used by the group's Users tab and the user's Groups tab. */
export async function setMembership(t: Target, pairs: { group: string; user: string }[], add: boolean) {
  const client = await iam(t);
  for (const { group, user } of pairs) {
    await client.send(
      add
        ? new AddUserToGroupCommand({ GroupName: group, UserName: user })
        : new RemoveUserFromGroupCommand({ GroupName: group, UserName: user }),
    );
  }
}

/** Deletes a group the way the console does: members, managed and inline policies go first. */
export async function deleteGroup(t: Target, name: string) {
  const client = await iam(t);
  const { Users = [] } = await client.send(new GetGroupCommand({ GroupName: name }));
  for (const u of Users) await client.send(new RemoveUserFromGroupCommand({ GroupName: name, UserName: u.UserName }));
  for (const p of await listAttached(client, "group", name)) {
    await client.send(new DetachGroupPolicyCommand({ GroupName: name, PolicyArn: p.PolicyArn }));
  }
  for (const p of await listInlineNames(client, "group", name)) {
    await client.send(new DeleteGroupPolicyCommand({ GroupName: name, PolicyName: p }));
  }
  await client.send(new DeleteGroupCommand({ GroupName: name }));
}

// ---------- Users ----------

export async function listUsers(t: Target) {
  const client = await iam(t);
  const users = await all(async (Marker) => {
    const r = await client.send(new ListUsersCommand({ Marker }));
    return { items: r.Users, marker: r.Marker, truncated: r.IsTruncated };
  });
  return Promise.all(
    users.map(async (u) => {
      const [groups, keys] = await Promise.all([
        listGroupsOfUser(client, u.UserName!),
        client.send(new ListAccessKeysCommand({ UserName: u.UserName })),
      ]);
      const active = (keys.AccessKeyMetadata ?? []).filter((k) => k.Status === "Active");
      return {
        name: u.UserName!,
        arn: u.Arn!,
        path: u.Path,
        createdAt: iso(u.CreateDate),
        groups: groups.length,
        passwordLastUsed: iso(u.PasswordLastUsed),
        accessKeyId: active[0]?.AccessKeyId,
        accessKeyCreatedAt: iso(active[0]?.CreateDate),
      };
    }),
  );
}

async function getLoginProfile(client: IAMClient, user: string) {
  try {
    const { LoginProfile } = await client.send(new GetLoginProfileCommand({ UserName: user }));
    return { createdAt: iso(LoginProfile?.CreateDate), passwordResetRequired: Boolean(LoginProfile?.PasswordResetRequired) };
  } catch (error) {
    if (isNoSuchEntity(error)) return null;
    throw error;
  }
}

export async function getUser(t: Target, name: string) {
  const client = await iam(t);
  const [{ User }, keys, groups, loginProfile] = await Promise.all([
    client.send(new GetUserCommand({ UserName: name })),
    client.send(new ListAccessKeysCommand({ UserName: name })),
    listGroupsOfUser(client, name),
    getLoginProfile(client, name),
  ]);
  const tags = tagsOf(User!.Tags);
  const accessKeys = await Promise.all(
    (keys.AccessKeyMetadata ?? []).map(async (k) => {
      const used = await client.send(new GetAccessKeyLastUsedCommand({ AccessKeyId: k.AccessKeyId }));
      return {
        id: k.AccessKeyId!,
        status: k.Status ?? "Active",
        createdAt: iso(k.CreateDate),
        lastUsed: iso(used.AccessKeyLastUsed?.LastUsedDate),
        // The console keeps an access key's description as a user tag keyed by the key ID.
        description: tags.find((tag) => tag.key === k.AccessKeyId)?.value,
      };
    }),
  );
  return {
    name: User!.UserName!,
    arn: User!.Arn!,
    path: User!.Path,
    createdAt: iso(User!.CreateDate),
    passwordLastUsed: iso(User!.PasswordLastUsed),
    permissionsBoundary: User!.PermissionsBoundary?.PermissionsBoundaryArn,
    consoleAccess: loginProfile,
    accessKeys,
    groups,
    tags,
  };
}

export interface CreateUserInput {
  name: string;
  console?: { password: string; passwordResetRequired: boolean };
  groups: string[];
  copyFrom?: string;
  policyArns: string[];
  permissionsBoundary?: string;
  tags: TagPair[];
}

export async function createUser(t: Target, input: CreateUserInput) {
  const client = await iam(t);
  await client.send(
    new CreateUserCommand({
      UserName: input.name,
      PermissionsBoundary: input.permissionsBoundary,
      Tags: input.tags.length ? sdkTags(input.tags) : undefined,
    }),
  );
  if (input.console) {
    await client.send(
      new CreateLoginProfileCommand({
        UserName: input.name,
        Password: input.console.password,
        PasswordResetRequired: input.console.passwordResetRequired,
      }),
    );
  }
  await addUserPermissions(t, input.name, input);
}

/**
 * The three ways the console adds permissions to a user: groups, copying another user's
 * groups and policies, or attaching policies directly.
 */
export async function addUserPermissions(
  t: Target,
  user: string,
  input: { groups?: string[]; copyFrom?: string; policyArns?: string[] },
) {
  const client = await iam(t);
  for (const group of input.groups ?? []) await client.send(new AddUserToGroupCommand({ GroupName: group, UserName: user }));
  if (input.copyFrom) {
    const source = input.copyFrom;
    const current = await listGroupsOfUser(client, user);
    for (const group of await listGroupsOfUser(client, source)) {
      if (!current.includes(group)) await client.send(new AddUserToGroupCommand({ GroupName: group, UserName: user }));
    }
    for (const p of await listAttached(client, "user", source)) {
      await client.send(new AttachUserPolicyCommand({ UserName: user, PolicyArn: p.PolicyArn }));
    }
    for (const policy of await listInlineNames(client, "user", source)) {
      const { document } = await getInlinePolicy(t, "user", source, policy);
      await client.send(new PutUserPolicyCommand({ UserName: user, PolicyName: policy, PolicyDocument: JSON.stringify(document) }));
    }
  }
  for (const arn of input.policyArns ?? []) await client.send(new AttachUserPolicyCommand({ UserName: user, PolicyArn: arn }));
}

/** What copying permissions from a user would add, for the review step. */
export async function permissionsToCopy(t: Target, user: string) {
  const client = await iam(t);
  const [groups, attached, inline] = await Promise.all([
    listGroupsOfUser(client, user),
    listAttached(client, "user", user),
    listInlineNames(client, "user", user),
  ]);
  return {
    groups,
    policies: [
      ...attached.map((p) => ({ name: p.PolicyName!, type: policyType(p.PolicyArn!) as string })),
      ...inline.map((p) => ({ name: p, type: "Customer inline" })),
    ],
  };
}

/** Turns console access on or off, or sets a new password. */
export async function setConsoleAccess(
  t: Target,
  user: string,
  input: { enabled: false } | { enabled: true; password: string; passwordResetRequired: boolean },
) {
  const client = await iam(t);
  const existing = await getLoginProfile(client, user);
  if (!input.enabled) {
    if (existing) await client.send(new DeleteLoginProfileCommand({ UserName: user }));
    return;
  }
  const profile = { UserName: user, Password: input.password, PasswordResetRequired: input.passwordResetRequired };
  if (existing) await client.send(new UpdateLoginProfileCommand(profile));
  else await client.send(new CreateLoginProfileCommand(profile));
}

/** The access key this console signs its requests with; removing it would lock the console out. */
async function assertNotConsoleKey(t: Target, keyIds: (string | undefined)[]) {
  const files = await readInstanceFiles(t.port);
  if (files && keyIds.includes(files.credentials.accessKeyId)) {
    throw new HttpError(
      409,
      "UsedByConsole",
      "This console signs its requests with this access key, so changing it would lock the console out of the emulator.",
    );
  }
}

/** Creates an access key and, like the console, stores its description as a tag on the user. */
export async function createAccessKey(t: Target, user: string, description?: string) {
  const client = await iam(t);
  const { AccessKey } = await client.send(new CreateAccessKeyCommand({ UserName: user }));
  if (description) {
    await client.send(new TagUserCommand({ UserName: user, Tags: [{ Key: AccessKey!.AccessKeyId, Value: description }] }));
  }
  return { id: AccessKey!.AccessKeyId!, secret: AccessKey!.SecretAccessKey!, createdAt: iso(AccessKey!.CreateDate) };
}

export async function setAccessKeyStatus(t: Target, user: string, id: string, status: "Active" | "Inactive") {
  if (status === "Inactive") await assertNotConsoleKey(t, [id]);
  await (await iam(t)).send(new UpdateAccessKeyCommand({ UserName: user, AccessKeyId: id, Status: status }));
}

export async function deleteAccessKey(t: Target, user: string, id: string) {
  await assertNotConsoleKey(t, [id]);
  const client = await iam(t);
  await client.send(new DeleteAccessKeyCommand({ UserName: user, AccessKeyId: id }));
  const tags = await listTags(t, "user", user);
  if (tags.some((tag) => tag.key === id)) await client.send(new UntagUserCommand({ UserName: user, TagKeys: [id] }));
}

/**
 * Deletes a user the way the console does: IAM refuses to delete a user that still has
 * access keys, policies, groups or a password, so those are removed first.
 */
export async function deleteUser(t: Target, name: string) {
  const client = await iam(t);
  const { AccessKeyMetadata = [] } = await client.send(new ListAccessKeysCommand({ UserName: name }));
  await assertNotConsoleKey(t, AccessKeyMetadata.map((k) => k.AccessKeyId));
  for (const k of AccessKeyMetadata) {
    await client.send(new DeleteAccessKeyCommand({ UserName: name, AccessKeyId: k.AccessKeyId }));
  }
  for (const p of await listAttached(client, "user", name)) {
    await client.send(new DetachUserPolicyCommand({ UserName: name, PolicyArn: p.PolicyArn }));
  }
  for (const p of await listInlineNames(client, "user", name)) {
    await client.send(new DeleteUserPolicyCommand({ UserName: name, PolicyName: p }));
  }
  for (const g of await listGroupsOfUser(client, name)) {
    await client.send(new RemoveUserFromGroupCommand({ UserName: name, GroupName: g }));
  }
  if (await getLoginProfile(client, name)) await client.send(new DeleteLoginProfileCommand({ UserName: name }));
  await client.send(new DeleteUserCommand({ UserName: name }));
}

// ---------- Roles ----------

function trustedEntities(document: unknown): string[] {
  const statements = (document as { Statement?: unknown })?.Statement;
  const list = (Array.isArray(statements) ? statements : [statements]) as { Principal?: unknown }[];
  return list.flatMap((s) => {
    const principal = s?.Principal;
    if (!principal) return [];
    if (principal === "*") return ["Anyone"];
    const p = principal as Record<string, string | string[]>;
    const values = (v?: string | string[]) => (v ? (Array.isArray(v) ? v : [v]) : []);
    return [
      ...values(p.Service).map((v) => `AWS Service: ${v.replace(/\.amazonaws\.com$/, "")}`),
      ...values(p.AWS).map((v) => `Account: ${v.match(/^arn:aws:iam::(\d{12}):/)?.[1] ?? v}`),
      ...values(p.Federated).map((v) => `Identity Provider: ${v}`),
    ];
  });
}

export async function listRoles(t: Target) {
  const client = await iam(t);
  const roles = await all(async (Marker) => {
    const r = await client.send(new ListRolesCommand({ Marker }));
    return { items: r.Roles, marker: r.Marker, truncated: r.IsTruncated };
  });
  return roles.map((r) => ({
    name: r.RoleName!,
    arn: r.Arn!,
    path: r.Path,
    createdAt: iso(r.CreateDate),
    description: r.Description,
    trustedEntities: trustedEntities(decodeDocument(r.AssumeRolePolicyDocument)),
    lastActivity: iso(r.RoleLastUsed?.LastUsedDate),
  }));
}

export async function getRole(t: Target, name: string) {
  const { Role } = await (await iam(t)).send(new GetRoleCommand({ RoleName: name }));
  const trust = decodeDocument(Role!.AssumeRolePolicyDocument);
  return {
    name: Role!.RoleName!,
    arn: Role!.Arn!,
    path: Role!.Path,
    description: Role!.Description,
    createdAt: iso(Role!.CreateDate),
    maxSessionDuration: Role!.MaxSessionDuration,
    lastActivity: iso(Role!.RoleLastUsed?.LastUsedDate),
    permissionsBoundary: Role!.PermissionsBoundary?.PermissionsBoundaryArn,
    trustPolicy: trust,
    trustedEntities: trustedEntities(trust),
    tags: tagsOf(Role!.Tags),
  };
}

export async function createRole(
  t: Target,
  input: {
    name: string;
    description?: string;
    trustPolicy: unknown;
    policyArns: string[];
    permissionsBoundary?: string;
    tags: TagPair[];
  },
) {
  const client = await iam(t);
  await client.send(
    new CreateRoleCommand({
      RoleName: input.name,
      Description: input.description || undefined,
      AssumeRolePolicyDocument: JSON.stringify(input.trustPolicy),
      PermissionsBoundary: input.permissionsBoundary,
      Tags: input.tags.length ? sdkTags(input.tags) : undefined,
    }),
  );
  for (const arn of input.policyArns) await client.send(new AttachRolePolicyCommand({ RoleName: input.name, PolicyArn: arn }));
  // Like the console: a role that EC2 can assume gets an instance profile of the same name.
  if (trustsEc2(input.trustPolicy)) {
    await client.send(new CreateInstanceProfileCommand({ InstanceProfileName: input.name }));
    await client.send(new AddRoleToInstanceProfileCommand({ InstanceProfileName: input.name, RoleName: input.name }));
  }
}

function trustsEc2(policy: unknown): boolean {
  const statements = (policy as { Statement?: unknown })?.Statement;
  const list = Array.isArray(statements) ? statements : [statements];
  return list.some((s) => {
    const service = (s as { Principal?: { Service?: unknown } })?.Principal?.Service;
    return (Array.isArray(service) ? service : [service]).includes("ec2.amazonaws.com");
  });
}

/** Instance profiles, to attach a role to an EC2 instance. */
export async function listInstanceProfiles(t: Target) {
  const client = await iam(t);
  const profiles = await all(async (Marker) => {
    const r = await client.send(new ListInstanceProfilesCommand({ Marker }));
    return { items: r.InstanceProfiles ?? [], marker: r.Marker, truncated: r.IsTruncated };
  });
  return profiles.map((p) => ({ name: p.InstanceProfileName!, arn: p.Arn!, roles: (p.Roles ?? []).map((r) => r.RoleName!) }));
}

export async function updateRole(t: Target, name: string, input: { description?: string; maxSessionDuration?: number }) {
  await (await iam(t)).send(
    new UpdateRoleCommand({ RoleName: name, Description: input.description, MaxSessionDuration: input.maxSessionDuration }),
  );
}

export async function updateTrustPolicy(t: Target, name: string, document: unknown) {
  await (await iam(t)).send(new UpdateAssumeRolePolicyCommand({ RoleName: name, PolicyDocument: JSON.stringify(document) }));
}

/** Deletes a role after detaching its policies and removing it from instance profiles. */
export async function deleteRole(t: Target, name: string) {
  const client = await iam(t);
  for (const p of await listAttached(client, "role", name)) {
    await client.send(new DetachRolePolicyCommand({ RoleName: name, PolicyArn: p.PolicyArn }));
  }
  for (const p of await listInlineNames(client, "role", name)) {
    await client.send(new DeleteRolePolicyCommand({ RoleName: name, PolicyName: p }));
  }
  const { InstanceProfiles = [] } = await client.send(new ListInstanceProfilesForRoleCommand({ RoleName: name }));
  for (const profile of InstanceProfiles) {
    await client.send(new RemoveRoleFromInstanceProfileCommand({ RoleName: name, InstanceProfileName: profile.InstanceProfileName }));
    // The console also deletes the instance profile it made with the role.
    if (profile.InstanceProfileName === name) await client.send(new DeleteInstanceProfileCommand({ InstanceProfileName: name }));
  }
  await client.send(new DeleteRoleCommand({ RoleName: name }));
}

// ---------- Managed policies ----------

export async function listPolicies(t: Target, scope: "Local" | "All") {
  const client = await iam(t);
  const policies = await all(async (Marker) => {
    const r = await client.send(new ListPoliciesCommand({ Scope: scope, Marker, MaxItems: 1000 }));
    return { items: r.Policies, marker: r.Marker, truncated: r.IsTruncated };
  });
  return policies.map((p) => ({
    name: p.PolicyName!,
    arn: p.Arn!,
    type: policyType(p.Arn!),
    attachmentCount: p.AttachmentCount ?? 0,
    boundaryCount: p.PermissionsBoundaryUsageCount ?? 0,
    description: p.Description,
    createdAt: iso(p.CreateDate),
    updatedAt: iso(p.UpdateDate),
  }));
}

export async function getPolicy(t: Target, arn: string, versionId?: string) {
  const client = await iam(t);
  const { Policy } = await client.send(new GetPolicyCommand({ PolicyArn: arn }));
  const version = versionId ?? Policy!.DefaultVersionId;
  const [{ PolicyVersion }, entities, versions] = await Promise.all([
    client.send(new GetPolicyVersionCommand({ PolicyArn: arn, VersionId: version })),
    client.send(new ListEntitiesForPolicyCommand({ PolicyArn: arn })),
    client.send(new ListPolicyVersionsCommand({ PolicyArn: arn })),
  ]);
  return {
    name: Policy!.PolicyName!,
    arn: Policy!.Arn!,
    type: policyType(arn),
    description: Policy!.Description,
    defaultVersion: Policy!.DefaultVersionId,
    version,
    createdAt: iso(Policy!.CreateDate),
    updatedAt: iso(Policy!.UpdateDate),
    document: decodeDocument(PolicyVersion?.Document),
    versions: (versions.Versions ?? []).map((v) => ({
      id: v.VersionId!,
      isDefault: Boolean(v.IsDefaultVersion),
      createdAt: iso(v.CreateDate),
    })),
    attachedTo: [
      ...(entities.PolicyUsers ?? []).map((u) => ({ type: "User" as const, name: u.UserName! })),
      ...(entities.PolicyGroups ?? []).map((g) => ({ type: "Group" as const, name: g.GroupName! })),
      ...(entities.PolicyRoles ?? []).map((r) => ({ type: "Role" as const, name: r.RoleName! })),
    ],
  };
}

export async function createPolicy(
  t: Target,
  input: { name: string; description?: string; document: unknown; tags: TagPair[] },
) {
  const { Policy } = await (await iam(t)).send(
    new CreatePolicyCommand({
      PolicyName: input.name,
      Description: input.description || undefined,
      PolicyDocument: JSON.stringify(input.document),
      Tags: input.tags.length ? sdkTags(input.tags) : undefined,
    }),
  );
  return { arn: Policy!.Arn! };
}

/** Saves an edited policy as a new version, as the console's "Save changes" does. */
export async function createPolicyVersion(t: Target, arn: string, document: unknown, setAsDefault: boolean) {
  const { PolicyVersion } = await (await iam(t)).send(
    new CreatePolicyVersionCommand({ PolicyArn: arn, PolicyDocument: JSON.stringify(document), SetAsDefault: setAsDefault }),
  );
  return { versionId: PolicyVersion!.VersionId! };
}

export async function setDefaultPolicyVersion(t: Target, arn: string, versionId: string) {
  await (await iam(t)).send(new SetDefaultPolicyVersionCommand({ PolicyArn: arn, VersionId: versionId }));
}

export async function deletePolicyVersions(t: Target, arn: string, versionIds: string[]) {
  const client = await iam(t);
  for (const id of versionIds) await client.send(new DeletePolicyVersionCommand({ PolicyArn: arn, VersionId: id }));
}

/** Deletes a customer managed policy: detaches it everywhere and removes old versions first. */
export async function deletePolicy(t: Target, arn: string) {
  if (isAwsManaged(arn)) throw new HttpError(400, "CannotDeleteAwsManaged", "AWS managed policies can't be deleted.");
  const client = await iam(t);
  const entities = await client.send(new ListEntitiesForPolicyCommand({ PolicyArn: arn }));
  for (const u of entities.PolicyUsers ?? []) await client.send(new DetachUserPolicyCommand({ UserName: u.UserName, PolicyArn: arn }));
  for (const r of entities.PolicyRoles ?? []) await client.send(new DetachRolePolicyCommand({ RoleName: r.RoleName, PolicyArn: arn }));
  for (const g of entities.PolicyGroups ?? []) await client.send(new DetachGroupPolicyCommand({ GroupName: g.GroupName, PolicyArn: arn }));
  const { Versions = [] } = await client.send(new ListPolicyVersionsCommand({ PolicyArn: arn }));
  for (const v of Versions.filter((v) => !v.IsDefaultVersion)) {
    await client.send(new DeletePolicyVersionCommand({ PolicyArn: arn, VersionId: v.VersionId }));
  }
  await client.send(new DeletePolicyCommand({ PolicyArn: arn }));
}

// ---------- Validation ----------

/** IAM user and role names: up to 64 characters; groups and policies: up to 128. */
export function iamNameParam(value: unknown, max = 64): string {
  if (typeof value !== "string" || !new RegExp(`^[\\w+=,.@-]{1,${max}}$`).test(value)) {
    throw new HttpError(400, "InvalidName", `"${String(value)}" is not a valid IAM name.`);
  }
  return value;
}

export function iamNamesParam(value: unknown, max = 64): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 100) throw new HttpError(400, "InvalidNames", "Choose at most 100 items.");
  return value.map((v) => iamNameParam(v, max));
}

export function policyArnParam(value: unknown): string {
  if (typeof value !== "string" || !/^arn:aws:iam::(aws|\d{12}):policy\/[\w+=,.@/-]{1,512}$/.test(value)) {
    throw new HttpError(400, "InvalidPolicyArn", "Invalid policy ARN.");
  }
  return value;
}

export function policyArnsParam(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 20) throw new HttpError(400, "InvalidPolicyArns", "Choose at most 20 policies.");
  return value.map(policyArnParam);
}

export function accessKeyIdParam(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Z0-9]{16,128}$/.test(value)) {
    throw new HttpError(400, "InvalidAccessKeyId", "Invalid access key ID.");
  }
  return value;
}

export function versionIdParam(value: unknown): string {
  if (typeof value !== "string" || !/^v\d{1,6}$/.test(value)) throw new HttpError(400, "InvalidVersion", "Invalid policy version.");
  return value;
}

export function tagsParam(value: unknown): TagPair[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 50) throw new HttpError(400, "InvalidTags", "Add at most 50 tags.");
  return value.map((tag) => {
    const { key, value: v } = (tag ?? {}) as { key?: unknown; value?: unknown };
    if (typeof key !== "string" || !key || key.length > 128 || key.startsWith("aws:")) {
      throw new HttpError(400, "InvalidTags", "Tag keys are 1 to 128 characters and can't start with aws:.");
    }
    if (v !== undefined && (typeof v !== "string" || v.length > 256)) {
      throw new HttpError(400, "InvalidTags", "Tag values are at most 256 characters.");
    }
    return { key, value: (v as string | undefined) ?? "" };
  });
}

export function descriptionParam(value: unknown, max = 1000): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || value.length > max) {
    throw new HttpError(400, "InvalidDescription", `Descriptions can be at most ${max} characters.`);
  }
  return value;
}
