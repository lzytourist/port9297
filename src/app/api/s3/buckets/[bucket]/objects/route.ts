import { objectKeyError } from "@/lib/validation";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { bucketParam, stringArray } from "@/server/services/params";
import { deleteObjects, listObjects, listVersions, putObject, settingsParam } from "@/server/services/s3";

type Context = RouteContext<"/api/s3/buckets/[bucket]/objects">;

/** One folder level: `?prefix=photos/&token=…`; `&versions=1` lists versions and delete markers. */
export const GET = route(async (request, { params }: Context) => {
  const url = new URL(request.url);
  const bucket = bucketParam((await params).bucket);
  const prefix = url.searchParams.get("prefix") ?? "";
  const token = url.searchParams.get("token") ?? undefined;
  const list = url.searchParams.get("versions") === "1" ? listVersions : listObjects;
  return Response.json(await list(targetOf(request), bucket, prefix, token));
});

/**
 * Uploads files: multipart form with `prefix`, `settings` (JSON) and, for each file, a `file`
 * field and a `path` field (its path inside an added folder, or its name).
 */
export const POST = route(async (request, { params }: Context) => {
  const bucket = bucketParam((await params).bucket);
  const target = targetOf(request);
  const form = await request.formData().catch(() => {
    throw new HttpError(400, "InvalidForm", "Send the files as multipart form data.");
  });
  const prefix = String(form.get("prefix") ?? "");
  const settings = settingsParam(form.get("settings") ? JSON.parse(String(form.get("settings"))) : undefined);
  const files = form.getAll("file").filter((f): f is File => f instanceof File);
  const paths = form.getAll("path").map(String);
  if (files.length === 0) throw new HttpError(400, "NoFiles", "Add at least one file to upload.");

  const results: { key: string; ok: boolean; size: number; error?: string }[] = [];
  for (const [i, file] of files.entries()) {
    const key = `${prefix}${paths[i] || file.name}`;
    const problem = objectKeyError(key);
    if (problem) {
      results.push({ key, ok: false, size: file.size, error: problem });
      continue;
    }
    try {
      await putObject(target, bucket, key, new Uint8Array(await file.arrayBuffer()), file.type, settings);
      results.push({ key, ok: true, size: file.size });
    } catch (e) {
      results.push({ key, ok: false, size: file.size, error: (e as Error).message });
    }
  }
  return Response.json({ results }, { status: 201 });
});

/**
 * Deletes objects, and folders with everything in them. Body: `{ keys, prefixes, versions }`,
 * where versions (`[{ key, versionId }]`) are deleted permanently.
 */
export const DELETE = route(async (request, { params }: Context) => {
  const bucket = bucketParam((await params).bucket);
  const body = await readJson<{ keys?: unknown; prefixes?: unknown; versions?: unknown }>(request);
  const keys = stringArray(body.keys, "keys");
  const prefixes = stringArray(body.prefixes, "prefixes");
  if (prefixes.some((p) => !p.endsWith("/"))) throw new HttpError(400, "InvalidParameter", 'Folder prefixes must end with "/".');
  const versions = Array.isArray(body.versions)
    ? (body.versions as { key?: unknown; versionId?: unknown }[]).map((v) => {
        if (typeof v?.key !== "string" || typeof v.versionId !== "string") throw new HttpError(400, "InvalidParameter", "Each version needs a key and version ID.");
        return { key: v.key, versionId: v.versionId };
      })
    : [];
  if (keys.length + prefixes.length + versions.length === 0) throw new HttpError(400, "NothingToDelete", "Select something to delete.");
  return Response.json(await deleteObjects(targetOf(request), bucket, keys, prefixes, versions));
});
