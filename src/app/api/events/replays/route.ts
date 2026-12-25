import { readJson, route, targetOf } from "@/server/http";
import { obj, replayParam } from "@/server/routes/events";
import { listReplays, startReplay } from "@/server/services/events";

export const GET = route(async (request) => Response.json({ replays: await listReplays(targetOf(request)) }));

/** Body: `{ form }` (Start replay). */
export const POST = route(async (request) => {
  await startReplay(targetOf(request), replayParam(obj(await readJson(request)).form));
  return new Response(null, { status: 201 });
});
