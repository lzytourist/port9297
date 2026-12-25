import { HttpError, readJson, route, targetOf } from "@/server/http";
import { descriptionParam, keyIdParam, obj, waitingPeriodParam } from "@/server/routes/kms";
import { getKey, scheduleDeletion, setEnabled, updateDescription } from "@/server/services/kms";

/** `?id=`: the key's configuration, policy, rotation, public key and tags. */
export const GET = route(async (request) => Response.json(await getKey(targetOf(request), keyIdParam(request))));

/** Body: `{ description }` (Edit) or `{ enabled }` (Key actions: Enable or Disable). */
export const PATCH = route(async (request) => {
  const v = obj(await readJson(request));
  const t = targetOf(request);
  const id = keyIdParam(request);
  if ("description" in v) await updateDescription(t, id, descriptionParam(v.description));
  else if (typeof v.enabled === "boolean") await setEnabled(t, id, v.enabled);
  else throw new HttpError(400, "ValidationException", "Nothing to change.");
  return new Response(null, { status: 204 });
});

/** `?id=&days=`: Schedule key deletion after the waiting period. */
export const DELETE = route(async (request) => {
  const days = waitingPeriodParam(new URL(request.url).searchParams.get("days") ?? "30");
  return Response.json(await scheduleDeletion(targetOf(request), keyIdParam(request), days));
});
