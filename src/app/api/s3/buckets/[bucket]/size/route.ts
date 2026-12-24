import { readJson, route, targetOf } from "@/server/http";
import { bucketParam, stringArray } from "@/server/services/params";
import { calculateSize } from "@/server/services/s3";

/** Calculate total size. Body: `{ keys, prefixes }`. */
export const POST = route(async (request, { params }: RouteContext<"/api/s3/buckets/[bucket]/size">) => {
  const body = await readJson<{ keys?: unknown; prefixes?: unknown }>(request);
  return Response.json(
    await calculateSize(
      targetOf(request),
      bucketParam((await params).bucket),
      stringArray(body.keys, "keys"),
      stringArray(body.prefixes, "prefixes"),
    ),
  );
});
