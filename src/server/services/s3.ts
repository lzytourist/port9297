import "server-only";
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListBucketsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  type BucketLocationConstraint,
  type S3Client,
} from "@aws-sdk/client-s3";
import { getClient } from "@/server/aws/clients";

export interface Target {
  port: number;
  region: string;
}

const s3 = (t: Target): Promise<S3Client> => getClient("s3", t.port, t.region);

export async function listBuckets(t: Target) {
  const { Buckets = [] } = await (await s3(t)).send(new ListBucketsCommand({}));
  return Buckets.map((b) => ({ name: b.Name!, createdAt: b.CreationDate?.toISOString() }));
}

/** Creates a bucket in the selected region, as the console does (us-east-1 takes no location). */
export async function createBucket(t: Target, name: string) {
  await (await s3(t)).send(
    new CreateBucketCommand({
      Bucket: name,
      ...(t.region === "us-east-1"
        ? {}
        : { CreateBucketConfiguration: { LocationConstraint: t.region as BucketLocationConstraint } }),
    }),
  );
}

export async function deleteBucket(t: Target, name: string) {
  await (await s3(t)).send(new DeleteBucketCommand({ Bucket: name }));
}

export interface ListedObjects {
  folders: string[];
  objects: { key: string; size: number; lastModified?: string; etag?: string; storageClass?: string }[];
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

/** Every key under `prefix` (all levels). */
async function allKeys(client: S3Client, bucket: string, prefix: string): Promise<string[]> {
  const keys: string[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix || undefined, ContinuationToken: token }),
    );
    keys.push(...(page.Contents ?? []).map((o) => o.Key!));
    token = page.NextContinuationToken;
  } while (token);
  return keys;
}

/** Deletes objects and everything under the given folder prefixes. Returns the number deleted. */
export async function deleteObjects(t: Target, bucket: string, keys: string[], prefixes: string[] = []) {
  const client = await s3(t);
  const targets = new Set(keys);
  for (const prefix of prefixes) for (const key of await allKeys(client, bucket, prefix)) targets.add(key);

  const all = [...targets];
  const errors: { key: string; message: string }[] = [];
  for (let i = 0; i < all.length; i += 1000) {
    const batch = all.slice(i, i + 1000);
    const result = await client.send(
      new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true } }),
    );
    for (const e of result.Errors ?? []) errors.push({ key: e.Key ?? "", message: e.Message ?? e.Code ?? "Error" });
  }
  return { deleted: all.length - errors.length, errors };
}

/** Deletes every object in a bucket (the console's "Empty" action). */
export async function emptyBucket(t: Target, bucket: string) {
  return deleteObjects(t, bucket, [], [""]);
}

export async function putObject(
  t: Target,
  bucket: string,
  key: string,
  body: Uint8Array,
  contentType?: string,
) {
  await (await s3(t)).send(
    new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType || undefined }),
  );
}

/** The console's "Create folder": an empty object whose key ends with "/". */
export async function createFolder(t: Target, bucket: string, prefix: string, name: string) {
  await putObject(t, bucket, `${prefix}${name}/`, new Uint8Array());
}

export async function headObject(t: Target, bucket: string, key: string) {
  const r = await (await s3(t)).send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
  return {
    key,
    size: r.ContentLength ?? 0,
    contentType: r.ContentType,
    lastModified: r.LastModified?.toISOString(),
    etag: r.ETag,
    storageClass: r.StorageClass ?? "STANDARD",
    serverSideEncryption: r.ServerSideEncryption,
    versionId: r.VersionId,
    metadata: r.Metadata ?? {},
  };
}

export async function getObject(t: Target, bucket: string, key: string) {
  const r = await (await s3(t)).send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  return { body: r.Body, contentType: r.ContentType, contentLength: r.ContentLength };
}
