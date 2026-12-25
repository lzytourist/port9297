import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj, queryParam } from "@/server/routes/events";
import { deleteBus, getBus, updateBus } from "@/server/services/events";

export const GET = route(async (request) => Response.json(await getBus(targetOf(request), queryParam(request, "name", "an event bus"))));

/** Body: `{ description }`. */
export const PATCH = route(async (request) => {
  const description = obj(await readJson(request)).description;
  if (typeof description !== "string" || description.length > 512) throw new HttpError(400, "ValidationException", "A description can have up to 512 characters.");
  await updateBus(targetOf(request), queryParam(request, "name", "an event bus"), description);
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  await deleteBus(targetOf(request), queryParam(request, "name", "an event bus"));
  return new Response(null, { status: 204 });
});
