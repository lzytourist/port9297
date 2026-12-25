import { readJson, route, targetOf } from "@/server/http";
import { obj, queryParam, tagsParam } from "@/server/routes/events";
import { setBusTags } from "@/server/services/events";

export const PUT = route(async (request) => {
  await setBusTags(targetOf(request), queryParam(request, "name", "an event bus"), tagsParam(obj(await readJson(request)).tags));
  return new Response(null, { status: 204 });
});
