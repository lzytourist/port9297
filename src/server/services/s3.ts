import "server-only";
import {
  CopyObjectCommand,
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteBucketCorsCommand,
  DeleteBucketLifecycleCommand,
  DeleteBucketPolicyCommand,
  DeleteBucketTaggingCommand,
  DeleteBucketWebsiteCommand,
  DeleteObjectsCommand,
  GetBucketAclCommand,
  GetBucketCorsCommand,
  GetBucketEncryptionCommand,
  GetBucketLifecycleConfigurationCommand,
  GetBucketOwnershipControlsCommand,
  GetBucketPolicyCommand,
  GetBucketTaggingCommand,
  GetBucketVersioningCommand,
  GetBucketWebsiteCommand,
  GetObjectAttributesCommand,
  GetObjectCommand,
  GetObjectLockConfigurationCommand,
  GetObjectTaggingCommand,
  GetPublicAccessBlockCommand,
  HeadObjectCommand,
  ListBucketsCommand,
  ListObjectsV2Command,
  ListObjectVersionsCommand,
  PutBucketCorsCommand,
  PutBucketEncryptionCommand,
  PutBucketLifecycleConfigurationCommand,
  PutBucketOwnershipControlsCommand,
  PutBucketPolicyCommand,
  PutBucketTaggingCommand,
  PutBucketVersioningCommand,
  PutBucketWebsiteCommand,
  PutObjectCommand,
  PutObjectLegalHoldCommand,
  PutObjectLockConfigurationCommand,
  PutObjectRetentionCommand,
  PutObjectTaggingCommand,
  PutPublicAccessBlockCommand,
  type BucketLocationConstraint,
  type ChecksumAlgorithm,
  type CORSRule,
  type LifecycleRule as SdkLifecycleRule,
  type ObjectAttributes,
  type S3Client,
  type ServerSideEncryption,
  type StorageClass,
  type TransitionStorageClass,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { PRESIGN_OPERATION } from "@/lib/snippets";
import { recordCall } from "@/server/recorder/recorder";
import {
  SYSTEM_METADATA,
  type CopySettingsMode,
  type Encryption,
  type EncryptionType,
  type LifecycleRule,
  type MetadataEntry,
  type ObjectOwnership,
  type ObjectSettings,
  type PublicAccessBlock,
  type TagPair,
  type VersioningStatus,
} from "@/lib/s3";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";

export interface Target {
  port: number;
  region: string;
}

const s3 = (t: Target): Promise<S3Client> => getClient("s3", t.port, t.region);

/** Runs a read that fails with one of `codes` when the setting isn't configured; returns null then. */
async function optional<T>(read: Promise<T>, ...codes: string[]): Promise<T | null> {
  try {
    return await read;
  } catch (error) {
    const name = (error as { name?: string; Code?: string }).name ?? (error as { Code?: string }).Code;
    if (name && codes.includes(name)) return null;
    throw error;
  }
}

const tagSet = (tags: TagPair[]) => tags.map((t) => ({ Key: t.key, Value: t.value }));
const tagPairs = (set?: { Key?: string; Value?: string }[]) => (set ?? []).map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" }));
const tagQuery = (tags?: TagPair[]) => (tags?.length ? new URLSearchParams(tags.map((t) => [t.key, t.value])).toString() : undefined);

// ---------- Buckets ----------

export async function listBuckets(t: Target) {
  const { Buckets = [] } = await (await s3(t)).send(new ListBucketsCommand({}));
  return Buckets.map((b) => ({
    name: b.Name!,
    region: b.BucketRegion ?? t.region,
    createdAt: b.CreationDate?.toISOString(),
  }));
}

export interface CreateBucketInput {
  name: string;
  ownership: ObjectOwnership;
  publicAccess: PublicAccessBlock;
  versioning: boolean;
  tags: TagPair[];
  encryption: Encryption;
  objectLock: boolean;
}

/** The console's Create bucket: the bucket, then each setting on the form. */
export async function createBucket(t: Target, input: CreateBucketInput) {
  const client = await s3(t);
  await client.send(
    new CreateBucketCommand({
      Bucket: input.name,
      ObjectOwnership: input.ownership,
      ObjectLockEnabledForBucket: input.objectLock || undefined,
      ...(t.region === "us-east-1"
        ? {}
        : { CreateBucketConfiguration: { LocationConstraint: t.region as BucketLocationConstraint } }),
    }),
  );
  await setPublicAccessBlock(t, input.name, input.publicAccess);
  // Object Lock turns versioning on by itself.
  if (input.versioning && !input.objectLock) await setVersioning(t, input.name, "Enabled");
  if (input.tags.length) await setBucketTags(t, input.name, input.tags);
  await setEncryption(t, input.name, input.encryption);
}

export async function deleteBucket(t: Target, name: string) {
  await (await s3(t)).send(new DeleteBucketCommand({ Bucket: name }));
}

/** True when the bucket has no objects, versions or delete markers. */
export async function isBucketEmpty(t: Target, bucket: string) {
  const r = await (await s3(t)).send(new ListObjectVersionsCommand({ Bucket: bucket, MaxKeys: 1 }));
  return !r.Versions?.length && !r.DeleteMarkers?.length;
}

/** Properties tab: versioning, tags, default encryption, Object Lock, static website. */
export async function getBucketProperties(t: Target, bucket: string) {
  const client = await s3(t);
  const [versioning, tags, encryption, lock, website] = await Promise.all([
    client.send(new GetBucketVersioningCommand({ Bucket: bucket })),
    optional(client.send(new GetBucketTaggingCommand({ Bucket: bucket })), "NoSuchTagSet", "NoSuchTagSetError"),
    optional(
      client.send(new GetBucketEncryptionCommand({ Bucket: bucket })),
      "ServerSideEncryptionConfigurationNotFoundError",
    ),
    optional(
      client.send(new GetObjectLockConfigurationCommand({ Bucket: bucket })),
      "ObjectLockConfigurationNotFoundError",
    ),
    optional(client.send(new GetBucketWebsiteCommand({ Bucket: bucket })), "NoSuchWebsiteConfiguration"),
  ]);
  const rule = encryption?.ServerSideEncryptionConfiguration?.Rules?.[0];
  const retention = lock?.ObjectLockConfiguration?.Rule?.DefaultRetention;
  return {
    versioning: (versioning.Status ?? "Unversioned") as VersioningStatus,
    tags: tagPairs(tags?.TagSet),
    encryption: {
      type: (rule?.ApplyServerSideEncryptionByDefault?.SSEAlgorithm ?? "AES256") as EncryptionType,
      kmsKeyId: rule?.ApplyServerSideEncryptionByDefault?.KMSMasterKeyID,
      bucketKey: Boolean(rule?.BucketKeyEnabled),
    },
    objectLock: lock?.ObjectLockConfiguration?.ObjectLockEnabled === "Enabled"
      ? {
          retention: retention
            ? { mode: retention.Mode as "GOVERNANCE" | "COMPLIANCE", days: retention.Days, years: retention.Years }
            : null,
        }
      : null,
    website: website
      ? {
          index: website.IndexDocument?.Suffix,
          error: website.ErrorDocument?.Key,
          redirectAll: website.RedirectAllRequestsTo
            ? { host: website.RedirectAllRequestsTo.HostName!, protocol: website.RedirectAllRequestsTo.Protocol }
            : undefined,
          routingRules: website.RoutingRules?.length ? website.RoutingRules : undefined,
        }
      : null,
  };
}

/** Permissions tab: Block Public Access, bucket policy, Object Ownership, ACL and CORS. */
export async function getBucketPermissions(t: Target, bucket: string) {
  const client = await s3(t);
  const [pab, policy, ownership, acl, cors] = await Promise.all([
    optional(client.send(new GetPublicAccessBlockCommand({ Bucket: bucket })), "NoSuchPublicAccessBlockConfiguration"),
    optional(client.send(new GetBucketPolicyCommand({ Bucket: bucket })), "NoSuchBucketPolicy"),
    optional(client.send(new GetBucketOwnershipControlsCommand({ Bucket: bucket })), "OwnershipControlsNotFoundError"),
    client.send(new GetBucketAclCommand({ Bucket: bucket })),
    optional(client.send(new GetBucketCorsCommand({ Bucket: bucket })), "NoSuchCORSConfiguration"),
  ]);
  const block = pab?.PublicAccessBlockConfiguration;
  return {
    publicAccess: {
      blockPublicAcls: Boolean(block?.BlockPublicAcls),
      ignorePublicAcls: Boolean(block?.IgnorePublicAcls),
      blockPublicPolicy: Boolean(block?.BlockPublicPolicy),
      restrictPublicBuckets: Boolean(block?.RestrictPublicBuckets),
    } satisfies PublicAccessBlock,
    policy: policy?.Policy ?? null,
    ownership: (ownership?.OwnershipControls?.Rules?.[0]?.ObjectOwnership ?? "ObjectWriter") as ObjectOwnership,
    acl: {
      owner: acl.Owner?.DisplayName ?? acl.Owner?.ID,
      grants: (acl.Grants ?? []).map((g) => ({
        grantee: g.Grantee?.URI ?? g.Grantee?.DisplayName ?? g.Grantee?.ID ?? g.Grantee?.EmailAddress ?? "-",
        type: g.Grantee?.Type,
        permission: g.Permission,
      })),
    },
    cors: cors?.CORSRules ?? null,
  };
}

export async function setVersioning(t: Target, bucket: string, status: "Enabled" | "Suspended") {
  await (await s3(t)).send(new PutBucketVersioningCommand({ Bucket: bucket, VersioningConfiguration: { Status: status } }));
}

export async function setBucketTags(t: Target, bucket: string, tags: TagPair[]) {
  const client = await s3(t);
  if (tags.length) await client.send(new PutBucketTaggingCommand({ Bucket: bucket, Tagging: { TagSet: tagSet(tags) } }));
  else await client.send(new DeleteBucketTaggingCommand({ Bucket: bucket }));
}

export async function setEncryption(t: Target, bucket: string, e: Encryption) {
  const kms = e.type !== "AES256";
  await (await s3(t)).send(
    new PutBucketEncryptionCommand({
      Bucket: bucket,
      ServerSideEncryptionConfiguration: {
        Rules: [
          {
            ApplyServerSideEncryptionByDefault: {
              SSEAlgorithm: e.type as ServerSideEncryption,
              KMSMasterKeyID: kms && e.kmsKeyId ? e.kmsKeyId : undefined,
            },
            // Bucket Keys apply to SSE-KMS only.
            BucketKeyEnabled: e.type === "aws:kms" ? e.bucketKey : undefined,
          },
        ],
      },
    }),
  );
}

export async function setObjectLockRetention(
  t: Target,
  bucket: string,
  retention: { mode: "GOVERNANCE" | "COMPLIANCE"; days?: number; years?: number } | null,
) {
  await (await s3(t)).send(
    new PutObjectLockConfigurationCommand({
      Bucket: bucket,
      ObjectLockConfiguration: {
        ObjectLockEnabled: "Enabled",
        Rule: retention
          ? { DefaultRetention: { Mode: retention.mode, Days: retention.days, Years: retention.years } }
          : undefined,
      },
    }),
  );
}

export interface WebsiteInput {
  index?: string;
  error?: string;
  redirectAll?: { host: string; protocol?: "http" | "https" };
  routingRules?: unknown[];
}

export async function setWebsite(t: Target, bucket: string, website: WebsiteInput | null) {
  const client = await s3(t);
  if (!website) {
    await client.send(new DeleteBucketWebsiteCommand({ Bucket: bucket }));
    return;
  }
  await client.send(
    new PutBucketWebsiteCommand({
      Bucket: bucket,
      WebsiteConfiguration: website.redirectAll
        ? { RedirectAllRequestsTo: { HostName: website.redirectAll.host, Protocol: website.redirectAll.protocol } }
        : {
            IndexDocument: { Suffix: website.index! },
            ErrorDocument: website.error ? { Key: website.error } : undefined,
            RoutingRules: website.routingRules as never,
          },
    }),
  );
}

export async function setPublicAccessBlock(t: Target, bucket: string, p: PublicAccessBlock) {
  await (await s3(t)).send(
    new PutPublicAccessBlockCommand({
      Bucket: bucket,
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: p.blockPublicAcls,
        IgnorePublicAcls: p.ignorePublicAcls,
        BlockPublicPolicy: p.blockPublicPolicy,
        RestrictPublicBuckets: p.restrictPublicBuckets,
      },
    }),
  );
}

export async function setBucketPolicy(t: Target, bucket: string, policy: string | null) {
  const client = await s3(t);
  if (policy) await client.send(new PutBucketPolicyCommand({ Bucket: bucket, Policy: policy }));
  else await client.send(new DeleteBucketPolicyCommand({ Bucket: bucket }));
}

export async function setOwnership(t: Target, bucket: string, ownership: ObjectOwnership) {
  await (await s3(t)).send(
    new PutBucketOwnershipControlsCommand({
      Bucket: bucket,
      OwnershipControls: { Rules: [{ ObjectOwnership: ownership }] },
    }),
  );
}

export async function setCors(t: Target, bucket: string, rules: CORSRule[] | null) {
  const client = await s3(t);
  if (rules?.length) await client.send(new PutBucketCorsCommand({ Bucket: bucket, CORSConfiguration: { CORSRules: rules } }));
  else await client.send(new DeleteBucketCorsCommand({ Bucket: bucket }));
}

// ---------- Lifecycle ----------

function fromSdkRule(r: SdkLifecycleRule): LifecycleRule {
  const f = r.Filter;
  const and = f?.And;
  return {
    id: r.ID ?? "",
    status: r.Status === "Enabled" ? "Enabled" : "Disabled",
    prefix: and?.Prefix ?? f?.Prefix ?? r.Prefix ?? "",
    tags: tagPairs(and?.Tags ?? (f?.Tag ? [f.Tag] : [])),
    minSize: and?.ObjectSizeGreaterThan ?? f?.ObjectSizeGreaterThan,
    maxSize: and?.ObjectSizeLessThan ?? f?.ObjectSizeLessThan,
    transitions: (r.Transitions ?? []).map((x) => ({ storageClass: x.StorageClass!, days: x.Days ?? 0 })),
    noncurrentTransitions: (r.NoncurrentVersionTransitions ?? []).map((x) => ({
      storageClass: x.StorageClass!,
      days: x.NoncurrentDays ?? 0,
      newerVersions: x.NewerNoncurrentVersions,
    })),
    expirationDays: r.Expiration?.Days,
    noncurrentExpiration: r.NoncurrentVersionExpiration
      ? { days: r.NoncurrentVersionExpiration.NoncurrentDays ?? 0, newerVersions: r.NoncurrentVersionExpiration.NewerNoncurrentVersions }
      : undefined,
    expiredDeleteMarkers: Boolean(r.Expiration?.ExpiredObjectDeleteMarker),
    abortMultipartDays: r.AbortIncompleteMultipartUpload?.DaysAfterInitiation,
  };
}

function toSdkRule(r: LifecycleRule): SdkLifecycleRule {
  const parts = [r.prefix, r.minSize, r.maxSize].filter((v) => v !== undefined && v !== "").length + r.tags.length;
  const filter =
    parts > 1
      ? {
          And: {
            Prefix: r.prefix || undefined,
            Tags: r.tags.length ? tagSet(r.tags) : undefined,
            ObjectSizeGreaterThan: r.minSize,
            ObjectSizeLessThan: r.maxSize,
          },
        }
      : r.tags.length
        ? { Tag: tagSet(r.tags)[0] }
        : r.minSize !== undefined
          ? { ObjectSizeGreaterThan: r.minSize }
          : r.maxSize !== undefined
            ? { ObjectSizeLessThan: r.maxSize }
            : { Prefix: r.prefix };
  return {
    ID: r.id,
    Status: r.status,
    Filter: filter,
    Transitions: r.transitions.length
      ? r.transitions.map((x) => ({ StorageClass: x.storageClass as TransitionStorageClass, Days: x.days }))
      : undefined,
    NoncurrentVersionTransitions: r.noncurrentTransitions.length
      ? r.noncurrentTransitions.map((x) => ({
          StorageClass: x.storageClass as TransitionStorageClass,
          NoncurrentDays: x.days,
          NewerNoncurrentVersions: x.newerVersions,
        }))
      : undefined,
    Expiration:
      r.expirationDays !== undefined
        ? { Days: r.expirationDays }
        : r.expiredDeleteMarkers
          ? { ExpiredObjectDeleteMarker: true }
          : undefined,
    NoncurrentVersionExpiration: r.noncurrentExpiration
      ? { NoncurrentDays: r.noncurrentExpiration.days, NewerNoncurrentVersions: r.noncurrentExpiration.newerVersions }
      : undefined,
    AbortIncompleteMultipartUpload:
      r.abortMultipartDays !== undefined ? { DaysAfterInitiation: r.abortMultipartDays } : undefined,
  };
}

export async function getLifecycleRules(t: Target, bucket: string): Promise<LifecycleRule[]> {
  const r = await optional(
    (await s3(t)).send(new GetBucketLifecycleConfigurationCommand({ Bucket: bucket })),
    "NoSuchLifecycleConfiguration",
  );
  return (r?.Rules ?? []).map(fromSdkRule);
}

/** Replaces the bucket's rules (S3 stores them as one configuration). */
export async function setLifecycleRules(t: Target, bucket: string, rules: LifecycleRule[]) {
  const client = await s3(t);
  if (rules.length === 0) await client.send(new DeleteBucketLifecycleCommand({ Bucket: bucket }));
  else {
    await client.send(
      new PutBucketLifecycleConfigurationCommand({ Bucket: bucket, LifecycleConfiguration: { Rules: rules.map(toSdkRule) } }),
    );
  }
}

// ---------- Objects ----------

export interface ObjectRow {
  key: string;
  size: number;
  lastModified?: string;
  etag?: string;
  storageClass?: string;
  versionId?: string;
  isLatest?: boolean;
  deleteMarker?: boolean;
}

export interface ListedObjects {
  folders: string[];
  objects: ObjectRow[];
  nextToken?: string;
}

/** One level of a bucket, like the console: folders (common prefixes) and objects under `prefix`. */
export async function listObjects(t: Target, bucket: string, prefix: string, token?: string): Promise<ListedObjects> {
  const result = await (await s3(t)).send(
    new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: prefix || undefined,
      Delimiter: "/",
      ContinuationToken: token || undefined,
      MaxKeys: 1000,
    }),
  );
  return {
    folders: (result.CommonPrefixes ?? []).map((p) => p.Prefix!).filter(Boolean),
    objects: (result.Contents ?? [])
      // The folder's own placeholder object ("photos/") is shown as the folder itself.
      .filter((o) => o.Key !== prefix)
      .map((o) => ({
        key: o.Key!,
        size: o.Size ?? 0,
        lastModified: o.LastModified?.toISOString(),
        etag: o.ETag,
        storageClass: o.StorageClass,
      })),
    nextToken: result.NextContinuationToken,
  };
}

/** "Show versions": every version and delete marker at one level. Token is `keyMarker|versionMarker`. */
export async function listVersions(t: Target, bucket: string, prefix: string, token?: string): Promise<ListedObjects> {
  const [keyMarker, versionMarker] = token ? token.split("|") : [];
  const r = await (await s3(t)).send(
    new ListObjectVersionsCommand({
      Bucket: bucket,
      Prefix: prefix || undefined,
      Delimiter: "/",
      KeyMarker: keyMarker || undefined,
      VersionIdMarker: versionMarker || undefined,
      MaxKeys: 1000,
    }),
  );
  const rows: ObjectRow[] = [
    ...(r.Versions ?? [])
      .filter((v) => v.Key !== prefix)
      .map((v) => ({
        key: v.Key!,
        size: v.Size ?? 0,
        lastModified: v.LastModified?.toISOString(),
        etag: v.ETag,
        storageClass: v.StorageClass,
        versionId: v.VersionId,
        isLatest: v.IsLatest,
      })),
    ...(r.DeleteMarkers ?? []).map((d) => ({
      key: d.Key!,
      size: 0,
      lastModified: d.LastModified?.toISOString(),
      versionId: d.VersionId,
      isLatest: d.IsLatest,
      deleteMarker: true,
    })),
  ].sort((a, b) => a.key.localeCompare(b.key) || (b.lastModified ?? "").localeCompare(a.lastModified ?? ""));
  return {
    folders: (r.CommonPrefixes ?? []).map((p) => p.Prefix!).filter(Boolean),
    objects: rows,
    nextToken: r.IsTruncated ? `${r.NextKeyMarker ?? ""}|${r.NextVersionIdMarker ?? ""}` : undefined,
  };
}

/** Every key under `prefix` (all levels). */
async function allKeys(client: S3Client, bucket: string, prefix: string) {
  const objects: { key: string; size: number }[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix || undefined, ContinuationToken: token }),
    );
    objects.push(...(page.Contents ?? []).map((o) => ({ key: o.Key!, size: o.Size ?? 0 })));
    token = page.NextContinuationToken;
  } while (token);
  return objects;
}

/** Every version and delete marker under `prefix`. */
async function allVersions(client: S3Client, bucket: string, prefix: string) {
  const versions: { Key: string; VersionId?: string }[] = [];
  let keyMarker: string | undefined;
  let versionMarker: string | undefined;
  for (;;) {
    const page = await client.send(
      new ListObjectVersionsCommand({
        Bucket: bucket,
        Prefix: prefix || undefined,
        KeyMarker: keyMarker,
        VersionIdMarker: versionMarker,
      }),
    );
    for (const v of [...(page.Versions ?? []), ...(page.DeleteMarkers ?? [])]) {
      versions.push({ Key: v.Key!, VersionId: v.VersionId });
    }
    if (!page.IsTruncated) break;
    keyMarker = page.NextKeyMarker;
    versionMarker = page.NextVersionIdMarker;
  }
  return versions;
}

async function deleteBatch(client: S3Client, bucket: string, objects: { Key: string; VersionId?: string }[]) {
  const errors: { key: string; message: string }[] = [];
  for (let i = 0; i < objects.length; i += 1000) {
    const result = await client.send(
      new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: objects.slice(i, i + 1000), Quiet: true } }),
    );
    for (const e of result.Errors ?? []) errors.push({ key: e.Key ?? "", message: e.Message ?? e.Code ?? "Error" });
  }
  return { deleted: objects.length - errors.length, errors };
}

/**
 * Deletes objects and everything under the given folder prefixes. In a versioned bucket this
 * adds delete markers, as the console does; listed `versions` are deleted permanently.
 */
export async function deleteObjects(
  t: Target,
  bucket: string,
  keys: string[],
  prefixes: string[] = [],
  versions: { key: string; versionId: string }[] = [],
) {
  const client = await s3(t);
  const targets = new Set(keys);
  for (const prefix of prefixes) for (const o of await allKeys(client, bucket, prefix)) targets.add(o.key);
  return deleteBatch(client, bucket, [
    ...[...targets].map((Key) => ({ Key })),
    ...versions.map((v) => ({ Key: v.key, VersionId: v.versionId })),
  ]);
}

/** The console's "Empty": every object, version and delete marker. */
export async function emptyBucket(t: Target, bucket: string) {
  const client = await s3(t);
  return deleteBatch(client, bucket, await allVersions(client, bucket, ""));
}

/** Total number of objects and bytes under the selected folders and objects. */
export async function calculateSize(t: Target, bucket: string, keys: string[], prefixes: string[]) {
  const client = await s3(t);
  const seen = new Map<string, number>();
  for (const prefix of prefixes) for (const o of await allKeys(client, bucket, prefix)) seen.set(o.key, o.size);
  for (const key of keys) {
    if (!seen.has(key)) {
      const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      seen.set(key, head.ContentLength ?? 0);
    }
  }
  return { objects: seen.size, bytes: [...seen.values()].reduce((a, b) => a + b, 0) };
}

/** PutObject/CopyObject fields for upload and copy settings. */
function settingsFields(s: ObjectSettings) {
  const fields: Record<string, unknown> = {};
  if (s.storageClass) fields.StorageClass = s.storageClass as StorageClass;
  if (s.encryption) {
    fields.ServerSideEncryption = s.encryption.type;
    if (s.encryption.type !== "AES256" && s.encryption.kmsKeyId) fields.SSEKMSKeyId = s.encryption.kmsKeyId;
  }
  const user: Record<string, string> = {};
  for (const m of s.metadata ?? []) {
    if (m.type === "User defined") user[m.key] = m.value;
    else {
      const field = SYSTEM_METADATA[m.key as keyof typeof SYSTEM_METADATA];
      fields[field] = field === "Expires" ? new Date(m.value) : m.value;
    }
  }
  if (s.metadata) fields.Metadata = user;
  return fields;
}

export async function putObject(
  t: Target,
  bucket: string,
  key: string,
  body: Uint8Array,
  contentType?: string,
  settings: ObjectSettings = {},
) {
  const fields = settingsFields(settings);
  const r = await (await s3(t)).send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType || undefined,
      ...fields,
      ChecksumAlgorithm: settings.checksum as ChecksumAlgorithm | undefined,
      Tagging: tagQuery(settings.tags),
    }),
  );
  return { versionId: r.VersionId };
}

/** The console's "Create folder": an empty object whose key ends with "/". */
export async function createFolder(t: Target, bucket: string, prefix: string, name: string, settings: ObjectSettings = {}) {
  await putObject(t, bucket, `${prefix}${name}/`, new Uint8Array(), undefined, { encryption: settings.encryption });
}

export async function getObjectDetails(t: Target, bucket: string, key: string, versionId?: string) {
  const client = await s3(t);
  const VersionId = versionId || undefined;
  const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key, VersionId }));
  const [tags, attributes] = await Promise.all([
    client.send(new GetObjectTaggingCommand({ Bucket: bucket, Key: key, VersionId })),
    client.send(
      new GetObjectAttributesCommand({
        Bucket: bucket,
        Key: key,
        VersionId,
        ObjectAttributes: ["Checksum"] as ObjectAttributes[],
      }),
    ),
  ]);
  const c = attributes.Checksum;
  const checksum = c?.ChecksumCRC64NVME
    ? { type: "CRC64NVME", value: c.ChecksumCRC64NVME }
    : c?.ChecksumCRC32
      ? { type: "CRC32", value: c.ChecksumCRC32 }
      : c?.ChecksumCRC32C
        ? { type: "CRC32C", value: c.ChecksumCRC32C }
        : c?.ChecksumSHA1
          ? { type: "SHA1", value: c.ChecksumSHA1 }
          : c?.ChecksumSHA256
            ? { type: "SHA256", value: c.ChecksumSHA256 }
            : null;
  const system: MetadataEntry[] = [];
  const add = (k: string, v?: string | Date) => v && system.push({ type: "System defined", key: k, value: v instanceof Date ? v.toUTCString() : v });
  add("Content-Type", head.ContentType);
  add("Cache-Control", head.CacheControl);
  add("Content-Disposition", head.ContentDisposition);
  add("Content-Encoding", head.ContentEncoding);
  add("Content-Language", head.ContentLanguage);
  add("Expires", head.Expires);
  return {
    key,
    size: head.ContentLength ?? 0,
    contentType: head.ContentType,
    lastModified: head.LastModified?.toISOString(),
    etag: head.ETag,
    storageClass: head.StorageClass ?? "STANDARD",
    encryption: {
      type: head.ServerSideEncryption as string | undefined,
      kmsKeyId: head.SSEKMSKeyId,
      bucketKey: Boolean(head.BucketKeyEnabled),
    },
    versionId: head.VersionId,
    checksum,
    metadata: [
      ...system,
      ...Object.entries(head.Metadata ?? {}).map(([k, v]) => ({ type: "User defined" as const, key: k, value: v })),
    ],
    tags: tagPairs(tags.TagSet),
    // HeadObject reports Object Lock settings, so no extra calls are needed.
    retention: head.ObjectLockMode
      ? { mode: head.ObjectLockMode, until: head.ObjectLockRetainUntilDate?.toISOString() }
      : null,
    legalHold: head.ObjectLockLegalHoldStatus === "ON",
  };
}

/** The versions of one object, newest first, for the object's Versions tab. */
export async function objectVersions(t: Target, bucket: string, key: string) {
  const client = await s3(t);
  const r = await client.send(new ListObjectVersionsCommand({ Bucket: bucket, Prefix: key }));
  return [
    ...(r.Versions ?? []).filter((v) => v.Key === key).map((v) => ({
      versionId: v.VersionId!,
      lastModified: v.LastModified?.toISOString(),
      size: v.Size ?? 0,
      storageClass: v.StorageClass,
      isLatest: Boolean(v.IsLatest),
      deleteMarker: false,
    })),
    ...(r.DeleteMarkers ?? []).filter((d) => d.Key === key).map((d) => ({
      versionId: d.VersionId!,
      lastModified: d.LastModified?.toISOString(),
      size: 0,
      storageClass: undefined,
      isLatest: Boolean(d.IsLatest),
      deleteMarker: true,
    })),
  ].sort((a, b) => (b.lastModified ?? "").localeCompare(a.lastModified ?? ""));
}

export async function getObject(t: Target, bucket: string, key: string, versionId?: string) {
  const r = await (await s3(t)).send(new GetObjectCommand({ Bucket: bucket, Key: key, VersionId: versionId || undefined }));
  return { body: r.Body, contentType: r.ContentType, contentLength: r.ContentLength };
}

export async function setObjectTags(t: Target, bucket: string, key: string, tags: TagPair[], versionId?: string) {
  await (await s3(t)).send(
    new PutObjectTaggingCommand({ Bucket: bucket, Key: key, VersionId: versionId || undefined, Tagging: { TagSet: tagSet(tags) } }),
  );
}

export async function setLegalHold(t: Target, bucket: string, key: string, on: boolean, versionId?: string) {
  await (await s3(t)).send(
    new PutObjectLegalHoldCommand({ Bucket: bucket, Key: key, VersionId: versionId || undefined, LegalHold: { Status: on ? "ON" : "OFF" } }),
  );
}

export async function setRetention(
  t: Target,
  bucket: string,
  key: string,
  retention: { mode: "GOVERNANCE" | "COMPLIANCE"; until: string } | null,
  versionId?: string,
) {
  await (await s3(t)).send(
    new PutObjectRetentionCommand({
      Bucket: bucket,
      Key: key,
      VersionId: versionId || undefined,
      Retention: retention ? { Mode: retention.mode, RetainUntilDate: new Date(retention.until) } : {},
      BypassGovernanceRetention: true,
    }),
  );
}

/** A presigned GET URL, as "Share with a presigned URL" (at most 12 hours from the console). */
export async function presignObject(t: Target, bucket: string, key: string, seconds: number, versionId?: string) {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 43200) {
    throw new HttpError(400, "InvalidExpiry", "Choose an expiry from 1 minute to 12 hours.");
  }
  const client = await s3(t);
  const url = await getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key, VersionId: versionId || undefined }), {
    expiresIn: seconds,
  });
  // Signing happens locally; it is logged so the call log shows how to do it from code.
  recordCall({
    port: t.port,
    region: t.region,
    service: "s3",
    operation: PRESIGN_OPERATION,
    input: { Bucket: bucket, Key: key, ...(versionId ? { VersionId: versionId } : {}), ExpiresIn: seconds },
    ok: true,
    durationMs: 0,
  });
  return url;
}

function copySource(bucket: string, key: string, versionId?: string) {
  const path = `${bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
  return versionId ? `${path}?versionId=${encodeURIComponent(versionId)}` : path;
}

/** CopyObject fields for "Additional copy settings". */
function copyFields(mode: CopySettingsMode, settings: ObjectSettings) {
  if (mode === "source") return { MetadataDirective: "COPY" as const, TaggingDirective: "COPY" as const };
  if (mode === "none") return { MetadataDirective: "REPLACE" as const, TaggingDirective: "REPLACE" as const };
  return {
    ...settingsFields(settings),
    MetadataDirective: settings.metadata ? ("REPLACE" as const) : ("COPY" as const),
    TaggingDirective: settings.tags ? ("REPLACE" as const) : ("COPY" as const),
    Tagging: tagQuery(settings.tags),
  };
}

export interface CopyInput {
  keys: string[];
  prefixes: string[];
  /** The folder the selection is in: copied keys keep their path below it. */
  sourcePrefix: string;
  destination: { bucket: string; prefix: string };
  mode: CopySettingsMode;
  settings: ObjectSettings;
  move: boolean;
}

/** Copy or Move: copies each object (and folder contents) to the destination, then deletes for a move. */
export async function copyObjects(t: Target, bucket: string, input: CopyInput) {
  const client = await s3(t);
  const sources = new Set(input.keys);
  for (const prefix of input.prefixes) {
    sources.add(prefix);
    for (const o of await allKeys(client, bucket, prefix)) sources.add(o.key);
  }
  const fields = copyFields(input.mode, input.settings);
  const failed: { key: string; message: string }[] = [];
  const done: string[] = [];
  for (const key of sources) {
    const target = `${input.destination.prefix}${key.slice(input.sourcePrefix.length)}`;
    if (input.destination.bucket === bucket && target === key && input.mode === "source") {
      failed.push({ key, message: "The source and destination are the same." });
      continue;
    }
    try {
      await client.send(
        new CopyObjectCommand({ Bucket: input.destination.bucket, Key: target, CopySource: copySource(bucket, key), ...fields }),
      );
      done.push(key);
    } catch (e) {
      failed.push({ key, message: (e as Error).message });
    }
  }
  if (input.move && done.length) {
    const result = await deleteBatch(client, bucket, done.map((Key) => ({ Key })));
    failed.push(...result.errors);
  }
  return { copied: done.length, failed };
}

/** "Rename object": a copy to the new name in the same folder, then the original is deleted. */
export async function renameObject(
  t: Target,
  bucket: string,
  key: string,
  newName: string,
  mode: CopySettingsMode,
  settings: ObjectSettings,
) {
  const folder = key.slice(0, key.lastIndexOf("/") + 1);
  const target = `${folder}${newName}`;
  if (target === key) throw new HttpError(400, "SameName", "Enter a different name.");
  const client = await s3(t);
  await client.send(new CopyObjectCommand({ Bucket: bucket, Key: target, CopySource: copySource(bucket, key), ...copyFields(mode, settings) }));
  await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: [{ Key: key }], Quiet: true } }));
  return { key: target };
}

/**
 * Edit storage class, encryption or metadata: S3 can't change these in place, so the console
 * copies the object onto itself with the new settings (a new version in a versioned bucket).
 */
export async function editObject(
  t: Target,
  bucket: string,
  key: string,
  change: { storageClass?: string; encryption?: ObjectSettings["encryption"]; metadata?: MetadataEntry[] },
) {
  const client = await s3(t);
  await client.send(
    new CopyObjectCommand({
      Bucket: bucket,
      Key: key,
      CopySource: copySource(bucket, key),
      ...settingsFields(change),
      // Keep what isn't being changed.
      MetadataDirective: change.metadata ? "REPLACE" : "COPY",
      TaggingDirective: "COPY",
    }),
  );
}

// ---------- Validation ----------

export function tagsParam(value: unknown, max: number): TagPair[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) throw new HttpError(400, "InvalidTags", `Add up to ${max} tags.`);
  return value.map((t) => {
    const { key, value: v } = (t ?? {}) as { key?: unknown; value?: unknown };
    if (typeof key !== "string" || !key || typeof (v ?? "") !== "string") throw new HttpError(400, "InvalidTags", "Each tag needs a key.");
    return { key, value: (v as string) ?? "" };
  });
}

export function settingsParam(value: unknown): ObjectSettings {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object") throw new HttpError(400, "InvalidSettings", "Settings must be an object.");
  const v = value as Record<string, unknown>;
  const s: ObjectSettings = {};
  if (v.storageClass !== undefined) {
    if (typeof v.storageClass !== "string") throw new HttpError(400, "InvalidStorageClass", "Choose a storage class.");
    s.storageClass = v.storageClass;
  }
  if (v.encryption !== undefined && v.encryption !== null) {
    const e = v.encryption as { type?: unknown; kmsKeyId?: unknown };
    if (e.type !== "AES256" && e.type !== "aws:kms" && e.type !== "aws:kms:dsse") {
      throw new HttpError(400, "InvalidEncryption", "Choose an encryption type.");
    }
    s.encryption = { type: e.type, kmsKeyId: typeof e.kmsKeyId === "string" && e.kmsKeyId ? e.kmsKeyId : undefined };
  }
  if (v.checksum !== undefined) s.checksum = v.checksum as ObjectSettings["checksum"];
  if (v.tags !== undefined) s.tags = tagsParam(v.tags, 10);
  if (v.metadata !== undefined) {
    if (!Array.isArray(v.metadata)) throw new HttpError(400, "InvalidMetadata", "Metadata must be a list.");
    s.metadata = v.metadata.map((m) => {
      const { type, key, value: val } = (m ?? {}) as Record<string, unknown>;
      if ((type !== "System defined" && type !== "User defined") || typeof key !== "string" || typeof val !== "string") {
        throw new HttpError(400, "InvalidMetadata", "Each metadata entry needs a type, key and value.");
      }
      if (type === "System defined" && !(key in SYSTEM_METADATA)) {
        throw new HttpError(400, "InvalidMetadata", `${key} isn't a system-defined metadata key you can set.`);
      }
      return { type, key, value: val };
    });
  }
  return s;
}

export function copyModeParam(value: unknown): CopySettingsMode {
  if (value === "source" || value === "none" || value === "specify") return value;
  throw new HttpError(400, "InvalidCopySettings", "Choose the additional copy settings.");
}

