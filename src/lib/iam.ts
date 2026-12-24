/** IAM helpers shared by pages and routes. */

export type PrincipalKind = "user" | "group" | "role";

export interface TagPair {
  key: string;
  value: string;
}

/** A row of a user's, group's or role's Permissions tab. */
export interface PermissionRow {
  name: string;
  /** Managed policies only; inline policies have no ARN. */
  arn?: string;
  type: "AWS managed" | "Customer managed" | "Customer inline";
  /** "Directly", or "Group <name>" for policies a user gets through a group. */
  attachedVia: string;
}

export const ACCOUNT_ID = "000000000000";

/** Valid IAM user and role names: 1 to 64 characters of letters, numbers and + = , . @ _ - */
export function iamNameError(name: string, max = 64): string | null {
  if (!name) return "Enter a name.";
  if (name.length > max) return `Names can be at most ${max} characters long.`;
  if (!/^[\w+=,.@-]+$/.test(name)) return "Use only letters, numbers and + = , . @ _ -";
  return null;
}

/** Basic checks on an IAM policy document; IAM itself validates the details. */
export function policyDocumentError(text: string, { trust = false } = {}): string | null {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    return `Invalid JSON: ${(e as Error).message}`;
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return "A policy must be a JSON object.";
  const { Version, Statement } = doc as { Version?: unknown; Statement?: unknown };
  if (Version !== "2012-10-17" && Version !== "2008-10-17") return 'Set "Version" to "2012-10-17".';
  const statements = Array.isArray(Statement) ? Statement : [Statement];
  if (!Statement || statements.length === 0) return 'A policy needs at least one "Statement".';
  for (const [i, s] of statements.entries()) {
    if (!s || typeof s !== "object") return `Statement ${i + 1} must be an object.`;
    const st = s as Record<string, unknown>;
    if (st.Effect !== "Allow" && st.Effect !== "Deny") return `Statement ${i + 1}: "Effect" must be "Allow" or "Deny".`;
    const action = st.Action ?? st.NotAction;
    if (!action || (Array.isArray(action) && action.length === 0)) return `Statement ${i + 1}: add an "Action".`;
    if (trust) {
      const principal = st.Principal;
      if (!principal || (typeof principal === "object" && Object.keys(principal).length === 0)) {
        return `Statement ${i + 1}: add a "Principal".`;
      }
    } else if (!st.Resource && !st.NotResource) {
      return `Statement ${i + 1}: add a "Resource".`;
    } else if (Array.isArray(st.Resource) && st.Resource.length === 0) {
      return `Statement ${i + 1}: add a "Resource".`;
    }
  }
  return null;
}

/** The document the console's JSON policy editor starts with. */
export const NEW_POLICY = JSON.stringify(
  { Version: "2012-10-17", Statement: [{ Sid: "Statement1", Effect: "Allow", Action: [], Resource: [] }] },
  null,
  4,
);

/** The trust policy the console's custom trust policy editor starts with. */
export const NEW_TRUST_POLICY = JSON.stringify(
  { Version: "2012-10-17", Statement: [{ Sid: "Statement1", Effect: "Allow", Principal: {}, Action: "sts:AssumeRole" }] },
  null,
  4,
);

/** Services offered under "Service or use case" when creating a role. */
export const ROLE_SERVICES = [
  { value: "lambda.amazonaws.com", label: "Lambda", useCase: "Lambda", description: "Allows Lambda functions to call AWS services on your behalf." },
  { value: "ec2.amazonaws.com", label: "EC2", useCase: "EC2", description: "Allows EC2 instances to call AWS services on your behalf." },
  { value: "apigateway.amazonaws.com", label: "API Gateway", useCase: "API Gateway", description: "Allows API Gateway to push logs to CloudWatch Logs." },
  { value: "events.amazonaws.com", label: "CloudWatch Events", useCase: "CloudWatch Events", description: "Allows CloudWatch Events to invoke targets and take actions on your behalf." },
  { value: "ecs-tasks.amazonaws.com", label: "Elastic Container Service", useCase: "Elastic Container Service Task", description: "Allows ECS tasks to call AWS services on your behalf." },
  { value: "states.amazonaws.com", label: "Step Functions", useCase: "Step Functions", description: "Allows Step Functions to access AWS resources on your behalf." },
  { value: "sns.amazonaws.com", label: "SNS", useCase: "SNS", description: "Allows SNS to call CloudWatch Logs on your behalf." },
  { value: "s3.amazonaws.com", label: "S3", useCase: "S3", description: "Allows S3 to call AWS services on your behalf." },
];

/** Trust policy for "AWS service". */
export function serviceTrustPolicy(service: string) {
  return {
    Version: "2012-10-17",
    Statement: [{ Effect: "Allow", Principal: { Service: service }, Action: "sts:AssumeRole" }],
  };
}

/** Trust policy for "AWS account", with the console's optional external ID and MFA conditions. */
export function accountTrustPolicy(accountId: string, options: { externalId?: string; requireMfa?: boolean }) {
  const condition: Record<string, Record<string, string>> = {};
  if (options.externalId) condition.StringEquals = { "sts:ExternalId": options.externalId };
  if (options.requireMfa) condition.Bool = { "aws:MultiFactorAuthPresent": "true" };
  return {
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Principal: { AWS: `arn:aws:iam::${accountId}:root` },
        Action: "sts:AssumeRole",
        ...(Object.keys(condition).length ? { Condition: condition } : {}),
      },
    ],
  };
}

/** The default IAM password policy: 8+ characters with three of four character types. */
export function passwordError(password: string, user?: string): string | null {
  if (password.length < 8) return "Use at least 8 characters.";
  if (password.length > 128) return "Use at most 128 characters.";
  const kinds = [/[A-Z]/, /[a-z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  if (kinds < 3) return "Use at least three of: uppercase letters, lowercase letters, numbers and symbols.";
  if (user && password === user) return "The password can't be the user name.";
  return null;
}

/** A random password that meets the default password policy. */
export function generatePassword(length = 16): string {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnopqrstuvwxyz", "23456789", "!@#$%^&*()_+-=[]{}|"];
  const random = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  const chars = sets.map((s) => s[random(s.length)]);
  const allChars = sets.join("");
  while (chars.length < length) chars.push(allChars[random(allChars.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export function tagsError(tags: TagPair[]): string | null {
  if (tags.length > 50) return "You can add up to 50 tags.";
  for (const t of tags) {
    if (!t.key) return "Enter a key for every tag.";
    if (t.key.length > 128) return "Tag keys can be at most 128 characters.";
    if (t.key.startsWith("aws:")) return "Tag keys can't start with aws:.";
    if (t.value.length > 256) return "Tag values can be at most 256 characters.";
  }
  if (new Set(tags.map((t) => t.key)).size !== tags.length) return "Each tag key can be used only once.";
  return null;
}

export const userHref = (name: string) => `/iam/users/details/${name}`;
export const groupHref = (name: string) => `/iam/groups/details/${name}`;
export const roleHref = (name: string) => `/iam/roles/details/${name}`;
export const policyHref = (arn: string) => `/iam/policies/details?arn=${encodeURIComponent(arn)}`;

/** API base paths for a user, group or role. */
export const principalApi = (kind: PrincipalKind, name: string) =>
  `/api/iam/${kind === "user" ? "users" : kind === "group" ? "groups" : "roles"}/${name}`;
export const principalHref = (kind: PrincipalKind, name: string) =>
  kind === "user" ? userHref(name) : kind === "group" ? groupHref(name) : roleHref(name);
