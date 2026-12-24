import { objectKeyError } from "@/lib/validation";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { bucketParam } from "@/server/services/params";
import { copyModeParam, renameObject, settingsParam } from "@/server/services/s3";

/** Rename object. Body: `{ key, newName, mode, settings }`. */
export const POST = route(async (request, { params }: RouteContext<"/api/s3/buckets/[bucket]/rename">) => {
  const body = await readJson<Record<string, unknown>>(request);
  if (typeof body.key !== "string" || !body.key) throw new HttpError(400, "MissingKey", "Choose an object.");
  const newName = typeof body.newName === "string" ? body.newName : "";
  const problem = !newName ? "Enter a new object name." : newName.includes("/") ? 'Object names can\'t contain "/".' : objectKeyError(newName);
  if (problem) throw new HttpError(400, "InvalidName", problem);
  return Response.json(
    await renameObject(targetOf(request), bucketParam((await params).bucket), body.key, newName, copyModeParam(body.mode), settingsParam(body.settings)),
  );
});
