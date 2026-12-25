import { readJson, route, targetOf } from "@/server/http";
import { nameParam, obj, rotationParam } from "@/server/routes/secrets";
import { rotateNow, setRotation } from "@/server/services/secrets";

/** Body: `{ rotation }` (Edit rotation configuration). */
export const PUT = route(async (request) => {
  await setRotation(targetOf(request), nameParam(request), rotationParam(obj(await readJson(request)).rotation));
  return new Response(null, { status: 204 });
});

/** Rotate secret immediately. */
export const POST = route(async (request) => Response.json(await rotateNow(targetOf(request), nameParam(request))));
