import { objectKeyError } from "@/lib/validation";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { bucketParam, stringArray } from "@/server/services/params";
import { deleteObjects, listObjects, putObject } from "@/server/services/s3";

type Context = RouteContext<"/api/s3/buckets/[bucket]/objects">;

/** One folder level: `?prefix=photos/&token=…`. */
export const GET = route(async (request, { params }: Context) => {
  const url = new URL(request.url);
  const bucket = bucketParam((await params).bucket);
  const prefix = url.searchParams.get("prefix") ?? "";
  const token = url.searchParams.get("token") ?? undefined;
  return Response.json(await listObjects(targetOf(request), bucket, prefix, token));
});

/** Uploads files (multipart form: `prefix` plus one or more `file` fields). */
export const POST = route(async (request, { params }: Context) => {
  const bucket = bucketParam((await params).bucket);
  const target = targetOf(request);
  const form = await request.formData().catch(() => {
    throw new HttpError(400, "InvalidForm", "Send the files as multipart form data.");
  });
  const prefix = String(form.get("prefix") ?? "");
  const files = form.getAll("file").filter((f): f is File => f instanceof File);
  if (files.length === 0) throw new HttpError(400, "NoFiles", "Choose at least one file to upload.");

  const uploaded: string[] = [];
  for (const file of files) {
    const key = `${prefix}${file.name}`;
    const problem = objectKeyError(key);
    if (problem) throw new HttpError(400, "InvalidKey", `${file.name}: ${problem}`);
    await putObject(target, bucket, key, new Uint8Array(await file.arrayBuffer()), file.type);
    uploaded.push(key);
  }
  return Response.json({ uploaded }, { status: 201 });
});

/** Deletes objects, and folders with everything in them. Body: `{ keys: [], prefixes: [] }`. */
export const DELETE = route(async (request, { params }: Context) => {
  const bucket = bucketParam((await params).bucket);
  const body = await readJson<{ keys?: unknown; prefixes?: unknown }>(request);
  const keys = stringArray(body.keys, "keys");
  const prefixes = stringArray(body.prefixes, "prefixes");
  if (prefixes.some((p) => !p.endsWith("/"))) {
    throw new HttpError(400, "InvalidParameter", 'Folder prefixes must end with "/".');
  }
  if (keys.length + prefixes.length === 0) throw new HttpError(400, "NothingToDelete", "Select something to delete.");
  return Response.json(await deleteObjects(targetOf(request), bucket, keys, prefixes));
});
