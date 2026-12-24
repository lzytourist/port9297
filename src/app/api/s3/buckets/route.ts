import { bucketNameError } from "@/lib/validation";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { createBucket, listBuckets } from "@/server/services/s3";

export const GET = route(async (request) => {
  return Response.json({ buckets: await listBuckets(targetOf(request)) });
});

export const POST = route(async (request) => {
  const { name } = await readJson<{ name?: unknown }>(request);
  if (typeof name !== "string") throw new HttpError(400, "MissingParameter", "Enter a bucket name.");
  const problem = bucketNameError(name);
  if (problem) throw new HttpError(400, "InvalidBucketName", problem);
  await createBucket(targetOf(request), name);
  return Response.json({ name }, { status: 201 });
});
