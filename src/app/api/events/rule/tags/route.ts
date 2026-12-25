import { readJson, route, targetOf } from "@/server/http";
import { obj, queryParam, tagsParam } from "@/server/routes/events";
import { setRuleTags } from "@/server/services/events";

export const PUT = route(async (request) => {
  await setRuleTags(targetOf(request), queryParam(request, "bus", "an event bus"), queryParam(request, "name", "a rule"), tagsParam(obj(await readJson(request)).tags));
  return new Response(null, { status: 204 });
});
