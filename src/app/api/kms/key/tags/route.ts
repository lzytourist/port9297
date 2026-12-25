import { readJson, route, targetOf } from "@/server/http";
import { keyIdParam, obj, tagsParam } from "@/server/routes/kms";
import { setTags } from "@/server/services/kms";

/** Body: `{ tags }`: the full set of tags (Edit tags). */
export const PUT = route(async (request) => {
  await setTags(targetOf(request), keyIdParam(request), tagsParam(obj(await readJson(request)).tags));
  return new Response(null, { status: 204 });
});
