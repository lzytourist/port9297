import { readJson, route, targetOf } from "@/server/http";
import { obj, queryParam, ruleParam } from "@/server/routes/events";
import { deleteRule, getRule, saveRule } from "@/server/services/events";

const at = (request: Request) => ({ bus: queryParam(request, "bus", "an event bus"), name: queryParam(request, "name", "a rule") });

export const GET = route(async (request) => {
  const { bus, name } = at(request);
  return Response.json(await getRule(targetOf(request), bus, name));
});

/** Body: `{ form }` (Edit rule). The bus and name come from the query. */
export const PUT = route(async (request) => {
  const { bus, name } = at(request);
  const f = ruleParam({ ...obj(obj(await readJson(request)).form), bus, name }, false);
  return Response.json(await saveRule(targetOf(request), f, false));
});

export const DELETE = route(async (request) => {
  const { bus, name } = at(request);
  await deleteRule(targetOf(request), bus, name);
  return new Response(null, { status: 204 });
});
