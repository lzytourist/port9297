import { bucketNameError } from "@/lib/validation";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { encryptionParam, ownershipParam, publicAccessParam } from "@/server/routes/s3";
import { createBucket, listBuckets, tagsParam } from "@/server/services/s3";

export const GET = route(async (request) => Response.json({ buckets: await listBuckets(targetOf(request)) }));

/** Create bucket. Body: `{ name, ownership, publicAccess, versioning, tags, encryption, objectLock }`. */
export const POST = route(async (request) => {
  const body = await readJson<Record<string, unknown>>(request);
  if (typeof body.name !== "string") throw new HttpError(400, "MissingParameter", "Enter a bucket name.");
  const problem = bucketNameError(body.name);
  if (problem) throw new HttpError(400, "InvalidBucketName", problem);
  const ownership = ownershipParam(body.ownership ?? "BucketOwnerEnforced");
  await createBucket(targetOf(request), {
    name: body.name,
    ownership,
    publicAccess: publicAccessParam(body.publicAccess),
    versioning: body.versioning === true,
    tags: tagsParam(body.tags, 50),
    encryption: encryptionParam(body.encryption),
    objectLock: body.objectLock === true,
  });
  return Response.json({ name: body.name }, { status: 201 });
});
