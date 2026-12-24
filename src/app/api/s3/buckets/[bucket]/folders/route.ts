import { folderNameError } from "@/lib/validation";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { bucketParam } from "@/server/services/params";
import { createFolder, settingsParam } from "@/server/services/s3";

/** Create folder. Body: `{ prefix, name, settings? }` (settings may carry encryption). */
export const POST = route(async (request, { params }: RouteContext<"/api/s3/buckets/[bucket]/folders">) => {
  const bucket = bucketParam((await params).bucket);
  const body = await readJson<{ prefix?: unknown; name?: unknown; settings?: unknown }>(request);
  const name = typeof body.name === "string" ? body.name : "";
  const problem = folderNameError(name);
  if (problem) throw new HttpError(400, "InvalidFolderName", problem);
  const prefix = typeof body.prefix === "string" ? body.prefix : "";
  await createFolder(targetOf(request), bucket, prefix, name, settingsParam(body.settings));
  return Response.json({ key: `${prefix}${name}/` }, { status: 201 });
});
