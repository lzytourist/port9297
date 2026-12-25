import { readJson, route, targetOf } from "@/server/http";
import { keyIdParam, obj, policyParam } from "@/server/routes/kms";
import { putPolicy } from "@/server/services/kms";

/** Body: `{ policy }`: the whole key policy. */
export const PUT = route(async (request) => {
  await putPolicy(targetOf(request), keyIdParam(request), policyParam(obj(await readJson(request)).policy));
  return new Response(null, { status: 204 });
});
