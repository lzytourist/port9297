import { readJson, route, targetOf } from "@/server/http";
import { nameParam, obj, policyParam } from "@/server/routes/secrets";
import { setPolicy } from "@/server/services/secrets";

/** Body: `{ policy }`; an empty policy deletes it. */
export const PUT = route(async (request) => {
  await setPolicy(targetOf(request), nameParam(request), policyParam(obj(await readJson(request)).policy));
  return new Response(null, { status: 204 });
});
