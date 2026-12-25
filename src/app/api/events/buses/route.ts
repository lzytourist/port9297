import { readJson, route, targetOf } from "@/server/http";
import { busParam, obj } from "@/server/routes/events";
import { createBus, listBuses } from "@/server/services/events";

export const GET = route(async (request) => Response.json({ buses: await listBuses(targetOf(request)) }));

/** Body: `{ form }` (Create event bus). */
export const POST = route(async (request) => {
  const f = busParam(obj(await readJson(request)).form, true);
  return Response.json(await createBus(targetOf(request), f), { status: 201 });
});
