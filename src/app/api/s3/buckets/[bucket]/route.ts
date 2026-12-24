import { route, targetOf } from "@/server/http";
import { bucketParam } from "@/server/services/params";
import { deleteBucket } from "@/server/services/s3";

export const DELETE = route(async (request, { params }: RouteContext<"/api/s3/buckets/[bucket]">) => {
  await deleteBucket(targetOf(request), bucketParam((await params).bucket));
  return new Response(null, { status: 204 });
});
