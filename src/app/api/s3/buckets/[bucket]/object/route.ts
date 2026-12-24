import { route, targetOf } from "@/server/http";
import { bucketParam, requiredQuery } from "@/server/services/params";
import { headObject } from "@/server/services/s3";

/** Object properties: `?key=…`. */
export const GET = route(async (request, { params }: RouteContext<"/api/s3/buckets/[bucket]/object">) => {
  const bucket = bucketParam((await params).bucket);
  const key = requiredQuery(new URL(request.url), "key");
  return Response.json(await headObject(targetOf(request), bucket, key));
});
