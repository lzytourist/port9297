import "server-only";
import {
  AttachRolePolicyCommand,
  AttachUserPolicyCommand,
  CreateAccessKeyCommand,
  CreatePolicyCommand,
  CreateRoleCommand,
  CreateUserCommand,
  DeleteAccessKeyCommand,
  DeleteLoginProfileCommand,
  DeletePolicyCommand,
  DeletePolicyVersionCommand,
  DeleteRoleCommand,
  DeleteRolePolicyCommand,
  DeleteUserCommand,
  DeleteUserPolicyCommand,
  DetachGroupPolicyCommand,
  DetachRolePolicyCommand,
  DetachUserPolicyCommand,
  GetPolicyCommand,
  GetPolicyVersionCommand,
  GetRoleCommand,
  GetUserCommand,
  ListAccessKeysCommand,
  ListAttachedRolePoliciesCommand,
  ListAttachedUserPoliciesCommand,
  ListEntitiesForPolicyCommand,
  ListGroupsForUserCommand,
  ListInstanceProfilesForRoleCommand,
  ListPoliciesCommand,
  ListPolicyVersionsCommand,
  ListRolePoliciesCommand,
  ListRolesCommand,
  ListUserPoliciesCommand,
  ListUsersCommand,
  RemoveRoleFromInstanceProfileCommand,
  RemoveUserFromGroupCommand,
  type IAMClient,
} from "@aws-sdk/client-iam";
import { getClient } from "@/server/aws/clients";
import { readInstanceFiles } from "@/server/emulator/files";
import { HttpError } from "@/server/http";
import type { Target } from "@/server/services/s3";

const iam = (t: Target): Promise<IAMClient> => getClient("iam", t.port, t.region);

/** IAM returns policy documents URL-encoded. */
function decodeDocument(document?: string): unknown {
  if (!document) return null;
  try {
    return JSON.parse(decodeURIComponent(document));
  } catch {
    return document;
  }
}

/** Collects every page of a paginated IAM list call. */
async function all<T>(fetch: (marker?: string) => Promise<{ items: T[]; marker?: string; truncated?: boolean }>) {
  const out: T[] = [];
  let marker: string | undefined;
  do {
    const page = await fetch(marker);
    out.push(...page.items);
    marker = page.truncated ? page.marker : undefined;
  } while (marker);
  return out;
}

export interface AttachedPolicy {
  name: string;
  arn: string;
}

// ---------- Users ----------

export async function listUsers(t: Target) {
  const client = await iam(t);
  const users = await all(async (Marker) => {
    const r = await client.send(new ListUsersCommand({ Marker }));
    return { items: r.Users ?? [], marker: r.Marker, truncated: r.IsTruncated };
  });
  return users.map((u) => ({
    name: u.UserName!,
    arn: u.Arn!,
    path: u.Path,
    createdAt: u.CreateDate?.toISOString(),
    passwordLastUsed: u.PasswordLastUsed?.toISOString(),
  }));
}

export async function getUser(t: Target, name: string) {
  const client = await iam(t);
  const [{ User }, attached, keys, groups] = await Promise.all([
    client.send(new GetUserCommand({ UserName: name })),
    client.send(new ListAttachedUserPoliciesCommand({ UserName: name })),
    client.send(new ListAccessKeysCommand({ UserName: name })),
    client.send(new ListGroupsForUserCommand({ UserName: name })),
  ]);
  return {
    name: User!.UserName!,
    arn: User!.Arn!,
    createdAt: User!.CreateDate?.toISOString(),
    policies: (attached.AttachedPolicies ?? []).map((p) => ({ name: p.PolicyName!, arn: p.PolicyArn! })),
    accessKeys: (keys.AccessKeyMetadata ?? []).map((k) => ({
      id: k.AccessKeyId!,
      status: k.Status,
      createdAt: k.CreateDate?.toISOString(),
    })),
    groups: (groups.Groups ?? []).map((g) => g.GroupName!),
  };
}

export async function createUser(t: Target, name: string, policyArns: string[]) {
  const client = await iam(t);
  await client.send(new CreateUserCommand({ UserName: name }));
  for (const arn of policyArns) await client.send(new AttachUserPolicyCommand({ UserName: name, PolicyArn: arn }));
}

/** The access key this console signs its requests with; removing it would lock the console out. */
async function assertNotConsoleKey(t: Target, keyIds: (string | undefined)[]) {
  const files = await readInstanceFiles(t.port);
  if (files && keyIds.includes(files.credentials.accessKeyId)) {
    throw new HttpError(
      409,
      "UsedByConsole",
      "This console signs its requests with this access key, so deleting it would lock the console out of the emulator.",
    );
  }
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
  const { AttachedPolicies = [] } = await client.send(new ListAttachedUserPoliciesCommand({ UserName: name }));
  for (const p of AttachedPolicies) {
    await client.send(new DetachUserPolicyCommand({ UserName: name, PolicyArn: p.PolicyArn }));
  }
  const { PolicyNames = [] } = await client.send(new ListUserPoliciesCommand({ UserName: name }));
  for (const policy of PolicyNames) await client.send(new DeleteUserPolicyCommand({ UserName: name, PolicyName: policy }));
  const { Groups = [] } = await client.send(new ListGroupsForUserCommand({ UserName: name }));
  for (const g of Groups) await client.send(new RemoveUserFromGroupCommand({ UserName: name, GroupName: g.GroupName }));
  try {
    await client.send(new DeleteLoginProfileCommand({ UserName: name }));
  } catch (error) {
    if ((error as { name?: string }).name !== "NoSuchEntityException" && (error as { name?: string }).name !== "NoSuchEntity") {
      throw error;
    }
  }
  await client.send(new DeleteUserCommand({ UserName: name }));
}

/** Creates an access key. The secret is returned only here, once, as in AWS. */
export async function createAccessKey(t: Target, user: string) {
  const { AccessKey } = await (await iam(t)).send(new CreateAccessKeyCommand({ UserName: user }));
  return { id: AccessKey!.AccessKeyId!, secret: AccessKey!.SecretAccessKey! };
}

export async function deleteAccessKey(t: Target, user: string, id: string) {
  await assertNotConsoleKey(t, [id]);
  await (await iam(t)).send(new DeleteAccessKeyCommand({ UserName: user, AccessKeyId: id }));
}

// ---------- Roles ----------

export interface RoleSummary {
  name: string;
  arn: string;
  path?: string;
  createdAt?: string;
  description?: string;
  /** Services allowed to assume the role, from its trust policy. */
  trustedServices: string[];
}

function trustedServices(document: unknown): string[] {
  const statements = (document as { Statement?: { Principal?: { Service?: string | string[] } }[] })?.Statement ?? [];
  return statements.flatMap((s) => {
    const service = s.Principal?.Service;
    return service ? (Array.isArray(service) ? service : [service]) : [];
  });
}

export async function listRoles(t: Target): Promise<RoleSummary[]> {
  const client = await iam(t);
  const roles = await all(async (Marker) => {
    const r = await client.send(new ListRolesCommand({ Marker }));
    return { items: r.Roles ?? [], marker: r.Marker, truncated: r.IsTruncated };
  });
  return roles.map((r) => ({
    name: r.RoleName!,
    arn: r.Arn!,
    path: r.Path,
    createdAt: r.CreateDate?.toISOString(),
    description: r.Description,
    trustedServices: trustedServices(decodeDocument(r.AssumeRolePolicyDocument)),
  }));
}

export async function getRole(t: Target, name: string) {
  const client = await iam(t);
  const [{ Role }, attached] = await Promise.all([
    client.send(new GetRoleCommand({ RoleName: name })),
    client.send(new ListAttachedRolePoliciesCommand({ RoleName: name })),
  ]);
  const trust = decodeDocument(Role!.AssumeRolePolicyDocument);
  return {
    name: Role!.RoleName!,
    arn: Role!.Arn!,
    path: Role!.Path,
    description: Role!.Description,
    createdAt: Role!.CreateDate?.toISOString(),
    maxSessionDuration: Role!.MaxSessionDuration,
    trustPolicy: trust,
    trustedServices: trustedServices(trust),
    policies: (attached.AttachedPolicies ?? []).map((p) => ({ name: p.PolicyName!, arn: p.PolicyArn! })),
  };
}

/** A trust policy that lets one AWS service assume the role. */
export function serviceTrustPolicy(service: string) {
  return {
    Version: "2012-10-17",
    Statement: [{ Effect: "Allow", Principal: { Service: service }, Action: "sts:AssumeRole" }],
  };
}

export async function createRole(
  t: Target,
  input: { name: string; description?: string; trustPolicy: unknown; policyArns: string[] },
) {
  const client = await iam(t);
  await client.send(
    new CreateRoleCommand({
      RoleName: input.name,
      Description: input.description || undefined,
      AssumeRolePolicyDocument: JSON.stringify(input.trustPolicy),
    }),
  );
  for (const arn of input.policyArns) {
    await client.send(new AttachRolePolicyCommand({ RoleName: input.name, PolicyArn: arn }));
  }
}

/** Deletes a role after detaching its policies and removing it from instance profiles. */
export async function deleteRole(t: Target, name: string) {
  const client = await iam(t);
  const { AttachedPolicies = [] } = await client.send(new ListAttachedRolePoliciesCommand({ RoleName: name }));
  for (const p of AttachedPolicies) {
    await client.send(new DetachRolePolicyCommand({ RoleName: name, PolicyArn: p.PolicyArn }));
  }
  const { PolicyNames = [] } = await client.send(new ListRolePoliciesCommand({ RoleName: name }));
  for (const policy of PolicyNames) await client.send(new DeleteRolePolicyCommand({ RoleName: name, PolicyName: policy }));
  const { InstanceProfiles = [] } = await client.send(new ListInstanceProfilesForRoleCommand({ RoleName: name }));
  for (const profile of InstanceProfiles) {
    await client.send(
      new RemoveRoleFromInstanceProfileCommand({ RoleName: name, InstanceProfileName: profile.InstanceProfileName }),
    );
  }
  await client.send(new DeleteRoleCommand({ RoleName: name }));
}

// ---------- Attach / detach ----------

export async function setPolicyAttachment(
  t: Target,
  kind: "user" | "role",
  name: string,
  policyArn: string,
  attach: boolean,
) {
  const client = await iam(t);
  if (kind === "user") {
    await client.send(
      attach
        ? new AttachUserPolicyCommand({ UserName: name, PolicyArn: policyArn })
        : new DetachUserPolicyCommand({ UserName: name, PolicyArn: policyArn }),
    );
  } else {
    await client.send(
      attach
        ? new AttachRolePolicyCommand({ RoleName: name, PolicyArn: policyArn })
        : new DetachRolePolicyCommand({ RoleName: name, PolicyArn: policyArn }),
    );
  }
}

// ---------- Policies ----------

export interface PolicySummary {
  name: string;
  arn: string;
  type: "AWS managed" | "Customer managed";
  attachmentCount?: number;
  description?: string;
  createdAt?: string;
  updatedAt?: string;
}

export async function listPolicies(t: Target, scope: "Local" | "All"): Promise<PolicySummary[]> {
  const client = await iam(t);
  const policies = await all(async (Marker) => {
    const r = await client.send(new ListPoliciesCommand({ Scope: scope, Marker, MaxItems: 1000 }));
    return { items: r.Policies ?? [], marker: r.Marker, truncated: r.IsTruncated };
  });
  return policies.map((p) => ({
    name: p.PolicyName!,
    arn: p.Arn!,
    type: p.Arn!.startsWith("arn:aws:iam::aws:") ? "AWS managed" : "Customer managed",
    attachmentCount: p.AttachmentCount,
    description: p.Description,
    createdAt: p.CreateDate?.toISOString(),
    updatedAt: p.UpdateDate?.toISOString(),
  }));
}

export async function getPolicy(t: Target, arn: string) {
  const client = await iam(t);
  const { Policy } = await client.send(new GetPolicyCommand({ PolicyArn: arn }));
  const { PolicyVersion } = await client.send(
    new GetPolicyVersionCommand({ PolicyArn: arn, VersionId: Policy!.DefaultVersionId }),
  );
  const entities = await client.send(new ListEntitiesForPolicyCommand({ PolicyArn: arn }));
  return {
    name: Policy!.PolicyName!,
    arn: Policy!.Arn!,
    type: arn.startsWith("arn:aws:iam::aws:") ? "AWS managed" : "Customer managed",
    description: Policy!.Description,
    defaultVersion: Policy!.DefaultVersionId,
    createdAt: Policy!.CreateDate?.toISOString(),
    updatedAt: Policy!.UpdateDate?.toISOString(),
    document: decodeDocument(PolicyVersion?.Document),
    attachedTo: [
      ...(entities.PolicyUsers ?? []).map((u) => ({ type: "User", name: u.UserName! })),
      ...(entities.PolicyRoles ?? []).map((r) => ({ type: "Role", name: r.RoleName! })),
      ...(entities.PolicyGroups ?? []).map((g) => ({ type: "Group", name: g.GroupName! })),
    ],
  };
}

export async function createPolicy(t: Target, input: { name: string; description?: string; document: unknown }) {
  const { Policy } = await (await iam(t)).send(
    new CreatePolicyCommand({
      PolicyName: input.name,
      Description: input.description || undefined,
      PolicyDocument: JSON.stringify(input.document),
    }),
  );
  return { arn: Policy!.Arn! };
}

/** Deletes a customer managed policy: detaches it everywhere and removes old versions first. */
export async function deletePolicy(t: Target, arn: string) {
  if (arn.startsWith("arn:aws:iam::aws:")) {
    throw new HttpError(400, "CannotDeleteAwsManaged", "AWS managed policies can't be deleted.");
  }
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

/** IAM user, role and policy names: up to 64 (roles/users) or 128 (policies) of [\w+=,.@-]. */
export function iamNameParam(value: string, max = 64): string {
  if (!new RegExp(`^[\\w+=,.@-]{1,${max}}$`).test(value)) {
    throw new HttpError(400, "InvalidName", `"${value}" is not a valid IAM name.`);
  }
  return value;
}

export function policyArnParam(value: unknown): string {
  if (typeof value !== "string" || !/^arn:aws:iam::(aws|\d{12}):policy\/[\w+=,.@/-]{1,512}$/.test(value)) {
    throw new HttpError(400, "InvalidPolicyArn", "Invalid policy ARN.");
  }
  return value;
}
