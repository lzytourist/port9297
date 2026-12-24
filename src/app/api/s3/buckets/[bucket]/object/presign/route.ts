import { readJson, route, targetOf } from "@/server/http";
import { bucketParam, requiredQuery } from "@/server/services/params";
import { presignObject } from "@/server/services/s3";

/** "Share with a presigned URL" for `?key=…`. Body: `{ seconds, versionId? }`. */
export const POST = route(async (request, { params }: RouteContext<"/api/s3/buckets/[bucket]/object/presign">) => {
  const url = new URL(request.url);
  const { seconds, versionId } = await readJson<{ seconds?: unknown; versionId?: unknown }>(request);
  const signed = await presignObject(
    targetOf(request),
    bucketParam((await params).bucket),
    requiredQuery(url, "key"),
    Number(seconds),
    typeof versionId === "string" ? versionId : undefined,
  );
  return Response.json({ url: signed, expiresAt: new Date(Date.now() + Number(seconds) * 1000).toISOString() });
});
