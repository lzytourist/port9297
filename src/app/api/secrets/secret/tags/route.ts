import { readJson, route, targetOf } from "@/server/http";
import { nameParam, obj, tagsParam } from "@/server/routes/secrets";
import { setTags } from "@/server/services/secrets";

/** Body: `{ tags }`: the full set of tags (Edit tags). */
export const PUT = route(async (request) => {
  await setTags(targetOf(request), nameParam(request), tagsParam(obj(await readJson(request)).tags));
  return new Response(null, { status: 204 });
});
