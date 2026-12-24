import { HttpError, readJson, route, targetOf } from "@/server/http";
import { bucketParam, stringArray } from "@/server/services/params";
import { copyModeParam, copyObjects, settingsParam } from "@/server/services/s3";

/**
 * Copy or Move. Body: `{ keys, prefixes, sourcePrefix, destination: { bucket, prefix }, mode,
 * settings, move }`.
 */
export const POST = route(async (request, { params }: RouteContext<"/api/s3/buckets/[bucket]/copy">) => {
  const body = await readJson<Record<string, unknown>>(request);
  const keys = stringArray(body.keys, "keys");
  const prefixes = stringArray(body.prefixes, "prefixes");
  if (keys.length + prefixes.length === 0) throw new HttpError(400, "NothingToCopy", "Select objects to copy.");
  const dest = (body.destination ?? {}) as { bucket?: unknown; prefix?: unknown };
  if (typeof dest.bucket !== "string") throw new HttpError(400, "MissingDestination", "Choose a destination.");
  const destPrefix = typeof dest.prefix === "string" ? dest.prefix : "";
  if (destPrefix && !destPrefix.endsWith("/")) throw new HttpError(400, "InvalidDestination", 'The destination folder must end with "/".');
  return Response.json(
    await copyObjects(targetOf(request), bucketParam((await params).bucket), {
      keys,
      prefixes,
      sourcePrefix: typeof body.sourcePrefix === "string" ? body.sourcePrefix : "",
      destination: { bucket: bucketParam(dest.bucket), prefix: destPrefix },
      mode: copyModeParam(body.mode),
      settings: settingsParam(body.settings),
      move: body.move === true,
    }),
  );
});
