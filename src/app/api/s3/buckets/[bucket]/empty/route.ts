import { route, targetOf } from "@/server/http";
import { bucketParam } from "@/server/services/params";
import { emptyBucket } from "@/server/services/s3";

/** Deletes every object, version and delete marker in the bucket. */
export const POST = route(async (request, { params }: RouteContext<"/api/s3/buckets/[bucket]/empty">) =>
  Response.json(await emptyBucket(targetOf(request), bucketParam((await params).bucket))),
);
