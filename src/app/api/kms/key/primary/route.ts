import { readJson, route, targetOf } from "@/server/http";
import { keyIdParam, obj, regionParam } from "@/server/routes/kms";
import { updatePrimaryRegion } from "@/server/services/kms";

/** Body: `{ region }` (Change primary Region): a replica's Region becomes the primary. */
export const PUT = route(async (request) => {
  await updatePrimaryRegion(targetOf(request), keyIdParam(request), regionParam(obj(await readJson(request)).region));
  return new Response(null, { status: 204 });
});
