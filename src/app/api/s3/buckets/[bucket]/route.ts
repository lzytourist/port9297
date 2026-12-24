import { route, targetOf } from "@/server/http";
import { bucketParam } from "@/server/services/params";
import { deleteBucket, isBucketEmpty } from "@/server/services/s3";

type Context = RouteContext<"/api/s3/buckets/[bucket]">;

/** Whether the bucket is empty, for the Delete bucket page. */
export const GET = route(async (request, { params }: Context) =>
  Response.json({ empty: await isBucketEmpty(targetOf(request), bucketParam((await params).bucket)) }),
);

export const DELETE = route(async (request, { params }: Context) => {
  await deleteBucket(targetOf(request), bucketParam((await params).bucket));
  return new Response(null, { status: 204 });
});
