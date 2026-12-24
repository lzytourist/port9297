import "server-only";
import {
  BLOCK_ALL,
  DEFAULT_ENCRYPTION,
  jsonError,
  type LifecycleRule,
  type Encryption,
  type ObjectOwnership,
  type PublicAccessBlock,
} from "@/lib/s3";
import { HttpError } from "@/server/http";

export const OWNERSHIP: ObjectOwnership[] = ["BucketOwnerEnforced", "BucketOwnerPreferred", "ObjectWriter"];

export function publicAccessParam(value: unknown): PublicAccessBlock {
  if (value === undefined) return BLOCK_ALL;
  const v = (value ?? {}) as Record<string, unknown>;
  const keys = Object.keys(BLOCK_ALL) as (keyof PublicAccessBlock)[];
  if (keys.some((k) => typeof v[k] !== "boolean")) {
    throw new HttpError(400, "InvalidPublicAccessBlock", "Set all four Block Public Access settings.");
  }
  return Object.fromEntries(keys.map((k) => [k, v[k]])) as unknown as PublicAccessBlock;
}

export function encryptionParam(value: unknown): Encryption {
  if (value === undefined) return DEFAULT_ENCRYPTION;
  const v = (value ?? {}) as Record<string, unknown>;
  if (v.type !== "AES256" && v.type !== "aws:kms" && v.type !== "aws:kms:dsse") {
    throw new HttpError(400, "InvalidEncryption", "Choose an encryption type.");
  }
  return {
    type: v.type,
    kmsKeyId: typeof v.kmsKeyId === "string" && v.kmsKeyId ? v.kmsKeyId : undefined,
    bucketKey: v.bucketKey !== false,
  };
}

export function ownershipParam(value: unknown): ObjectOwnership {
  if (OWNERSHIP.includes(value as ObjectOwnership)) return value as ObjectOwnership;
  throw new HttpError(400, "InvalidOwnership", "Choose an Object Ownership setting.");
}

/** A JSON document sent as text from an editor (bucket policy, CORS). */
export function jsonTextParam(value: unknown, what: string): string {
  if (typeof value !== "string" || !value.trim()) throw new HttpError(400, "MissingDocument", `Enter the ${what}.`);
  const problem = jsonError(value);
  if (problem) throw new HttpError(400, "MalformedJSON", problem);
  return value;
}

const nonNegative = (v: unknown, what: string) => {
  if (v === undefined || v === null) return undefined;
  if (!Number.isInteger(v) || (v as number) < 0) throw new HttpError(400, "InvalidLifecycleRule", `${what} must be a whole number of 0 or more.`);
  return v as number;
};

export function lifecycleRuleParam(value: unknown): LifecycleRule {
  const v = (value ?? {}) as Record<string, unknown>;
  if (typeof v.id !== "string" || !v.id || v.id.length > 255) throw new HttpError(400, "InvalidLifecycleRule", "Enter a rule name of up to 255 characters.");
  const list = (x: unknown) => (Array.isArray(x) ? x : []) as Record<string, unknown>[];
  return {
    id: v.id,
    status: v.status === "Disabled" ? "Disabled" : "Enabled",
    prefix: typeof v.prefix === "string" ? v.prefix : "",
    tags: list(v.tags).map((t) => ({ key: String(t.key ?? ""), value: String(t.value ?? "") })),
    minSize: nonNegative(v.minSize, "Minimum object size"),
    maxSize: nonNegative(v.maxSize, "Maximum object size"),
    transitions: list(v.transitions).map((x) => ({ storageClass: String(x.storageClass), days: nonNegative(x.days, "Days")! })),
    noncurrentTransitions: list(v.noncurrentTransitions).map((x) => ({
      storageClass: String(x.storageClass),
      days: nonNegative(x.days, "Days")!,
      newerVersions: nonNegative(x.newerVersions, "Number of newer versions"),
    })),
    expirationDays: nonNegative(v.expirationDays, "Days"),
    noncurrentExpiration: v.noncurrentExpiration
      ? {
          days: nonNegative((v.noncurrentExpiration as Record<string, unknown>).days, "Days")!,
          newerVersions: nonNegative((v.noncurrentExpiration as Record<string, unknown>).newerVersions, "Number of newer versions"),
        }
      : undefined,
    expiredDeleteMarkers: v.expiredDeleteMarkers === true,
    abortMultipartDays: nonNegative(v.abortMultipartDays, "Days"),
  };
}
