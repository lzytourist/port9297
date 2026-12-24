import { folderNameError } from "@/lib/validation";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { bucketParam } from "@/server/services/params";
import { createFolder } from "@/server/services/s3";

/** Body: `{ prefix: "photos/", name: "2026" }` creates "photos/2026/". */
export const POST = route(async (request, { params }: RouteContext<"/api/s3/buckets/[bucket]/folders">) => {
  const bucket = bucketParam((await params).bucket);
  const { prefix = "", name } = await readJson<{ prefix?: unknown; name?: unknown }>(request);
  if (typeof prefix !== "string" || typeof name !== "string") {
    throw new HttpError(400, "InvalidParameter", "Folder name and prefix must be text.");
  }
  const problem = folderNameError(name);
  if (problem) throw new HttpError(400, "InvalidFolderName", problem);
  await createFolder(targetOf(request), bucket, prefix, name);
  return Response.json({ key: `${prefix}${name}/` }, { status: 201 });
});
