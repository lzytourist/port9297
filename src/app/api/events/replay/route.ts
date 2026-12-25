import { route, targetOf } from "@/server/http";
import { queryParam } from "@/server/routes/events";
import { cancelReplay, getReplay } from "@/server/services/events";

export const GET = route(async (request) => Response.json(await getReplay(targetOf(request), queryParam(request, "name", "a replay"))));

/** Cancel replay. */
export const DELETE = route(async (request) => {
  await cancelReplay(targetOf(request), queryParam(request, "name", "a replay"));
  return new Response(null, { status: 204 });
});
