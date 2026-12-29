/**
 * Shared types, JWT decoding, validators and trust-policy builder for Amazon Cognito
 * (user pools and identity pools). Pure functions: safe in browser and server.
 */

export interface TagPair {
  key: string;
  value: string;
}

export const AUTH_FLOWS = [
  "ALLOW_USER_PASSWORD_AUTH",
  "ALLOW_ADMIN_USER_PASSWORD_AUTH",
  "ALLOW_REFRESH_TOKEN_AUTH",
  "ALLOW_USER_SRP_AUTH",
  "ALLOW_CUSTOM_AUTH",
] as const;

export const OAUTH_SCOPES = ["openid", "email", "profile", "phone", "aws.cognito.signin.user.admin"] as const;

export interface UserPoolSummary {
  id: string;
  name: string;
  status: string;
  createdAt?: string;
}

export interface UserPoolClientItem {
  clientId: string;
  clientName: string;
  hasSecret: boolean;
  authFlows: string[];
  oauthFlows: string[];
  oauthScopes: string[];
  callbackUrls: string[];
}

export interface ResourceServerItem {
  identifier: string;
  name: string;
  scopes: { name: string; description: string }[];
}

export interface UserPoolDetails extends UserPoolSummary {
  arn: string;
  issuer: string;
  jwksUrl: string;
  domain?: string;
  autoVerifiedAttributes: string[];
  mfa: string;
  estimatedUsers: number;
  clients: UserPoolClientItem[];
  resourceServers: ResourceServerItem[];
  tags: TagPair[];
}

export interface CognitoUserItem {
  username: string;
  status: string;
  enabled: boolean;
  email?: string;
  sub?: string;
  createdAt?: string;
  groups: string[];
}

export interface CognitoGroupItem {
  name: string;
  description: string;
  precedence?: number;
}

export interface IdentityPoolSummary {
  id: string;
  name: string;
}

export interface IdentityPoolProvider {
  providerName: string;
  clientId: string;
}

export interface IdentityPoolDetails extends IdentityPoolSummary {
  allowUnauthenticated: boolean;
  providers: IdentityPoolProvider[];
  authenticatedRoleArn?: string;
  unauthenticatedRoleArn?: string;
  identities: { id: string; lastModified?: string }[];
  tags: TagPair[];
}

export interface DecodedToken {
  header: Record<string, unknown>;
  claims: Record<string, unknown>;
}

export interface SignInResult {
  challenge?: string;
  idToken?: string;
  accessToken?: string;
  refreshToken?: string;
  idClaims?: Record<string, unknown>;
  accessClaims?: Record<string, unknown>;
  expiresIn?: number;
}

export interface CredentialsResult {
  identityId: string;
  accessKeyId: string;
  expiration?: string;
  authenticated: boolean;
}

export function poolIdFromArn(arn: string): string {
  const i = arn.lastIndexOf("/");
  return i >= 0 ? arn.slice(i + 1) : arn;
}

export function issuerFor(port: number, poolId: string): string {
  return `https://127.0.0.1:${port}/${poolId}`;
}

export function providerNameFor(region: string, poolId: string): string {
  return `cognito-idp.${region}.amazonaws.com/${poolId}`;
}

/** Decodes a JWT without verifying it (for display only). */
export function decodeJwt(token: string): DecodedToken | null {
  const parts = token.split(".");
  if (parts.length < 2) return null;
  const parse = (s: string) => {
    const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const text =
      typeof atob === "function" ? decodeURIComponent(escape(atob(padded))) : Buffer.from(padded, "base64").toString("utf8");
    return JSON.parse(text) as Record<string, unknown>;
  };
  try {
    return { header: parse(parts[0]), claims: parse(parts[1]) };
  } catch {
    return null;
  }
}

export function userStatusIndicator(status: string, enabled: boolean): { type: "success" | "warning" | "stopped" | "pending" | "error"; label: string } {
  if (!enabled) return { type: "stopped", label: "Disabled" };
  if (status === "CONFIRMED") return { type: "success", label: "Confirmed" };
  if (status === "FORCE_CHANGE_PASSWORD") return { type: "warning", label: "Force change password" };
  if (status === "UNCONFIRMED") return { type: "pending", label: "Unconfirmed" };
  if (status === "RESET_REQUIRED") return { type: "warning", label: "Reset required" };
  return { type: "pending", label: status || "Unknown" };
}

export function userPoolFormError(input: { name: string }): string | null {
  const n = input.name.trim();
  if (!n) return "Enter a user pool name.";
  if (n.length > 128) return "User pool name must be 128 characters or fewer.";
  return null;
}

export function clientFormError(input: { name: string }): string | null {
  return input.name.trim() ? null : "Enter an app client name.";
}

export function userFormError(input: { username: string; password?: string }): string | null {
  if (!input.username.trim()) return "Enter a username.";
  if (input.password && input.password.length < 8) return "Password must be at least 8 characters.";
  return null;
}

export function identityPoolFormError(input: { name: string }): string | null {
  const n = input.name.trim();
  if (!n) return "Enter an identity pool name.";
  if (!/^[\w\s+=,.@-]+$/.test(n)) return "Name may contain letters, numbers, spaces and _ + = , . @ - only.";
  return null;
}

/** Trust policy for the authenticated / unauthenticated role of an identity pool. */
export function identityPoolTrustPolicy(identityPoolId: string, kind: "authenticated" | "unauthenticated") {
  return {
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Principal: { Federated: "cognito-identity.amazonaws.com" },
        Action: "sts:AssumeRoleWithWebIdentity",
        Condition: {
          StringEquals: { "cognito-identity.amazonaws.com:aud": identityPoolId },
          "ForAnyValue:StringLike": { "cognito-identity.amazonaws.com:amr": kind },
        },
      },
    ],
  };
}
