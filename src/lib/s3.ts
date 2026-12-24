/** Shared S3 types, options and links, used by pages and the server. */

export interface TagPair {
  key: string;
  value: string;
}

export type ObjectOwnership = "BucketOwnerEnforced" | "BucketOwnerPreferred" | "ObjectWriter";

export const OWNERSHIP_LABELS: Record<ObjectOwnership, string> = {
  BucketOwnerEnforced: "Bucket owner enforced",
  BucketOwnerPreferred: "Bucket owner preferred",
  ObjectWriter: "Object writer",
};

export interface PublicAccessBlock {
  blockPublicAcls: boolean;
  ignorePublicAcls: boolean;
  blockPublicPolicy: boolean;
  restrictPublicBuckets: boolean;
}

export const BLOCK_ALL: PublicAccessBlock = {
  blockPublicAcls: true,
  ignorePublicAcls: true,
  blockPublicPolicy: true,
  restrictPublicBuckets: true,
};

/** The four Block Public Access settings, in the console's order. */
export const PUBLIC_ACCESS_SETTINGS: { key: keyof PublicAccessBlock; label: string; description: string }[] = [
  {
    key: "blockPublicAcls",
    label: "Block public access to buckets and objects granted through new access control lists (ACLs)",
    description:
      "S3 will block public access permissions applied to newly added buckets or objects, and prevent the creation of new public access ACLs for existing buckets and objects.",
  },
  {
    key: "ignorePublicAcls",
    label: "Block public access to buckets and objects granted through any access control lists (ACLs)",
    description: "S3 will ignore all ACLs that grant public access to buckets and objects.",
  },
  {
    key: "blockPublicPolicy",
    label: "Block public access to buckets and objects granted through new public bucket or access point policies",
    description:
      "S3 will block new bucket and access point policies that grant public access to buckets and objects.",
  },
  {
    key: "restrictPublicBuckets",
    label: "Block public and cross-account access to buckets and objects through any public bucket or access point policies",
    description:
      "S3 will ignore public and cross-account access for buckets or access points with policies that grant public access to buckets and objects.",
  },
];

export type EncryptionType = "AES256" | "aws:kms" | "aws:kms:dsse";

export const ENCRYPTION_LABELS: Record<EncryptionType, string> = {
  AES256: "Server-side encryption with Amazon S3 managed keys (SSE-S3)",
  "aws:kms": "Server-side encryption with AWS Key Management Service keys (SSE-KMS)",
  "aws:kms:dsse": "Dual-layer server-side encryption with AWS Key Management Service keys (DSSE-KMS)",
};

export interface Encryption {
  type: EncryptionType;
  /** KMS key ARN or alias; empty means the AWS managed key (aws/s3). */
  kmsKeyId?: string;
  bucketKey: boolean;
}

export const DEFAULT_ENCRYPTION: Encryption = { type: "AES256", bucketKey: true };

export const STORAGE_CLASSES = [
  { value: "STANDARD", label: "Standard", description: "Frequently accessed data (more than once a month) with milliseconds access." },
  { value: "INTELLIGENT_TIERING", label: "Intelligent-Tiering", description: "Data with changing or unknown access patterns." },
  { value: "STANDARD_IA", label: "Standard-IA", description: "Infrequently accessed data (once a month) with milliseconds access." },
  { value: "ONEZONE_IA", label: "One Zone-IA", description: "Recreatable, infrequently accessed data (once a month) stored in a single Availability Zone." },
  { value: "GLACIER_IR", label: "Glacier Instant Retrieval", description: "Long-lived archive data accessed once a quarter with instant retrieval in milliseconds." },
  { value: "GLACIER", label: "Glacier Flexible Retrieval (formerly Glacier)", description: "Long-lived archive data accessed once a year with retrieval of minutes to hours." },
  { value: "DEEP_ARCHIVE", label: "Glacier Deep Archive", description: "Long-lived archive data accessed less than once a year with retrieval of hours." },
  { value: "REDUCED_REDUNDANCY", label: "Reduced redundancy", description: "Noncritical, frequently accessed data with milliseconds access (not recommended as S3 Standard is more cost effective)." },
];

export function storageClassLabel(value?: string): string {
  return STORAGE_CLASSES.find((c) => c.value === (value ?? "STANDARD"))?.label ?? value ?? "Standard";
}

export const CHECKSUM_FUNCTIONS = ["CRC64NVME", "CRC32", "CRC32C", "SHA1", "SHA256"] as const;
export type ChecksumFunction = (typeof CHECKSUM_FUNCTIONS)[number];

export const CHECKSUM_LABELS: Record<ChecksumFunction, string> = {
  CRC64NVME: "CRC64NVME",
  CRC32: "CRC32",
  CRC32C: "CRC32C",
  SHA1: "SHA-1",
  SHA256: "SHA-256",
};

/** System-defined metadata the console lets you set, mapped to the PutObject field. */
export const SYSTEM_METADATA = {
  "Content-Type": "ContentType",
  "Cache-Control": "CacheControl",
  "Content-Disposition": "ContentDisposition",
  "Content-Encoding": "ContentEncoding",
  "Content-Language": "ContentLanguage",
  Expires: "Expires",
} as const;

export type SystemMetadataKey = keyof typeof SYSTEM_METADATA;

export interface MetadataEntry {
  type: "System defined" | "User defined";
  key: string;
  value: string;
}

/** Upload, copy and edit settings: what "Properties" or "Specify settings" can change. */
export interface ObjectSettings {
  storageClass?: string;
  /** Leave out to use the bucket's default encryption. */
  encryption?: { type: EncryptionType; kmsKeyId?: string };
  checksum?: ChecksumFunction;
  tags?: TagPair[];
  metadata?: MetadataEntry[];
}

export type CopySettingsMode = "source" | "none" | "specify";

export type VersioningStatus = "Enabled" | "Suspended" | "Unversioned";

export interface LifecycleRule {
  id: string;
  status: "Enabled" | "Disabled";
  /** Empty prefix and no tags means the whole bucket. */
  prefix: string;
  tags: TagPair[];
  minSize?: number;
  maxSize?: number;
  transitions: { storageClass: string; days: number }[];
  noncurrentTransitions: { storageClass: string; days: number; newerVersions?: number }[];
  expirationDays?: number;
  noncurrentExpiration?: { days: number; newerVersions?: number };
  expiredDeleteMarkers: boolean;
  abortMultipartDays?: number;
}

/** Storage classes a lifecycle rule can move objects to, with the console's minimum days. */
export const TRANSITION_CLASSES = [
  { value: "STANDARD_IA", label: "Standard-IA", minDays: 30 },
  { value: "INTELLIGENT_TIERING", label: "Intelligent-Tiering", minDays: 0 },
  { value: "ONEZONE_IA", label: "One Zone-IA", minDays: 30 },
  { value: "GLACIER_IR", label: "Glacier Instant Retrieval", minDays: 0 },
  { value: "GLACIER", label: "Glacier Flexible Retrieval (formerly Glacier)", minDays: 0 },
  { value: "DEEP_ARCHIVE", label: "Glacier Deep Archive", minDays: 0 },
];

// ---------- Links ----------

export const bucketHref = (bucket: string, tab?: string) => `/s3/buckets/${bucket}${tab ? `?tab=${tab}` : ""}`;

export function folderHref(bucket: string, prefix: string) {
  return prefix ? `/s3/buckets/${bucket}?prefix=${encodeURIComponent(prefix)}` : `/s3/buckets/${bucket}`;
}

export function objectHref(bucket: string, key: string, versionId?: string) {
  return `/s3/buckets/${bucket}/object?key=${encodeURIComponent(key)}${versionId ? `&versionId=${encodeURIComponent(versionId)}` : ""}`;
}

/** S3 > Buckets > bucket > folder > ... breadcrumbs for a key or prefix. */
export function pathCrumbs(bucket: string, keyOrPrefix: string) {
  const parts = keyOrPrefix.split("/").filter(Boolean);
  const folders = keyOrPrefix.endsWith("/") ? parts : parts.slice(0, -1);
  return [
    { text: "S3", href: "/s3" },
    { text: "General purpose buckets", href: "/s3" },
    { text: bucket, href: folderHref(bucket, "") },
    ...folders.map((part, i) => ({ text: part, href: folderHref(bucket, `${folders.slice(0, i + 1).join("/")}/`) })),
  ];
}

export const bucketArn = (bucket: string) => `arn:aws:s3:::${bucket}`;
export const s3Uri = (bucket: string, key = "") => `s3://${bucket}/${key}`;

/** The object's URL on the emulator (path style, as the emulator is reached by address). */
export const objectUrl = (port: number | null | undefined, bucket: string, key: string) =>
  `https://127.0.0.1:${port ?? "PORT"}/${bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;

// ---------- Validation ----------

/** S3 tags: up to 10 on an object or 50 on a bucket. */
export function s3TagsError(tags: TagPair[], max: number): string | null {
  if (tags.length > max) return `You can add up to ${max} tags.`;
  for (const t of tags) {
    if (!t.key) return "Enter a key for every tag.";
    if (t.key.length > 128) return "Tag keys can be at most 128 characters.";
    if (t.value.length > 256) return "Tag values can be at most 256 characters.";
    if (t.key.toLowerCase().startsWith("aws:")) return 'Tag keys can\'t start with "aws:".';
  }
  if (new Set(tags.map((t) => t.key)).size !== tags.length) return "Each tag key can be used only once.";
  return null;
}

export function metadataError(entries: MetadataEntry[]): string | null {
  for (const m of entries) {
    if (!m.key) return "Enter a key for every metadata entry.";
    if (m.type === "System defined" && !(m.key in SYSTEM_METADATA)) return `Choose a system-defined key for ${m.key}.`;
    if (m.type === "User defined" && !/^[A-Za-z0-9!#$&'*+.^_`|~-]+$/.test(m.key)) {
      return `"${m.key}" can't be used as a metadata key.`;
    }
  }
  const userBytes = entries
    .filter((m) => m.type === "User defined")
    .reduce((n, m) => n + new TextEncoder().encode(`x-amz-meta-${m.key}${m.value}`).length, 0);
  if (userBytes > 2048) return "User-defined metadata can be at most 2 KB.";
  return null;
}

/** Basic checks on a JSON document typed into an editor. */
export function jsonError(text: string): string | null {
  try {
    JSON.parse(text);
    return null;
  } catch (e) {
    return `Invalid JSON: ${(e as Error).message}`;
  }
}

/** The phrase the console asks for when deleting objects. */
export function deleteObjectsPhrase(versioning: VersioningStatus, specificVersions: boolean): string {
  if (specificVersions) return "permanently delete";
  return versioning === "Unversioned" ? "permanently delete" : "delete";
}
