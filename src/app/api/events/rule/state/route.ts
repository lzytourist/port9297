import { readJson, route, targetOf } from "@/server/http";
import { obj, queryParam } from "@/server/routes/events";
import { setRuleState } from "@/server/services/events";

/** Body: `{ enabled }`. */
export const PUT = route(async (request) => {
  await setRuleState(targetOf(request), queryParam(request, "bus", "an event bus"), queryParam(request, "name", "a rule"), obj(await readJson(request)).enabled === true);
  return new Response(null, { status: 204 });
});
