import { HttpError, readJson, route, targetOf } from "@/server/http";
import { bucketParam, requiredQuery } from "@/server/services/params";
import { editObject, getObjectDetails, setLegalHold, setObjectTags, setRetention, settingsParam, tagsParam } from "@/server/services/s3";

type Context = RouteContext<"/api/s3/buckets/[bucket]/object">;

/** `?key=…&versionId=…`: the object's properties. */
export const GET = route(async (request, { params }: Context) => {
  const url = new URL(request.url);
  return Response.json(
    await getObjectDetails(
      targetOf(request),
      bucketParam((await params).bucket),
      requiredQuery(url, "key"),
      url.searchParams.get("versionId") ?? undefined,
    ),
  );
});

/**
 * Edits one property of `?key=…`. Body: `{ tags }`, `{ storageClass }`, `{ encryption }`,
 * `{ metadata }`, `{ legalHold }` or `{ retention }` (null removes it).
 */
export const PATCH = route(async (request, { params }: Context) => {
  const url = new URL(request.url);
  const bucket = bucketParam((await params).bucket);
  const key = requiredQuery(url, "key");
  const versionId = url.searchParams.get("versionId") ?? undefined;
  const t = targetOf(request);
  const body = await readJson<Record<string, unknown>>(request);
  if ("tags" in body) await setObjectTags(t, bucket, key, tagsParam(body.tags, 10), versionId);
  else if ("legalHold" in body) await setLegalHold(t, bucket, key, body.legalHold === true, versionId);
  else if ("retention" in body) {
    const r = body.retention as { mode?: unknown; until?: unknown } | null;
    if (r && ((r.mode !== "GOVERNANCE" && r.mode !== "COMPLIANCE") || typeof r.until !== "string" || isNaN(Date.parse(r.until)))) {
      throw new HttpError(400, "InvalidRetention", "Choose a retention mode and a date.");
    }
    await setRetention(t, bucket, key, r ? { mode: r.mode as "GOVERNANCE" | "COMPLIANCE", until: r.until as string } : null, versionId);
  } else {
    const s = settingsParam(body);
    if (!s.storageClass && !s.encryption && !s.metadata) throw new HttpError(400, "NothingToChange", "Nothing to change.");
    await editObject(t, bucket, key, s);
  }
  return new Response(null, { status: 204 });
});
