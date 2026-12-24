import { route, targetOf } from "@/server/http";
import { bucketParam, requiredQuery } from "@/server/services/params";
import { objectVersions } from "@/server/services/s3";

/** `?key=…`: the object's versions and delete markers, newest first. */
export const GET = route(async (request, { params }: RouteContext<"/api/s3/buckets/[bucket]/object/versions">) => {
  const url = new URL(request.url);
  return Response.json({
    versions: await objectVersions(targetOf(request), bucketParam((await params).bucket), requiredQuery(url, "key")),
  });
});
