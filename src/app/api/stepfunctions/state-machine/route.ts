import { readJson, route, targetOf } from "@/server/http";
import { arnParam, machineParam, obj } from "@/server/routes/sfn";
import { deleteStateMachine, getStateMachine, updateStateMachine } from "@/server/services/sfn";

export const GET = route(async (request) => Response.json(await getStateMachine(targetOf(request), arnParam(request))));

/** Body: `{ form }`: saves the definition and Config. */
export const PUT = route(async (request) => Response.json(await updateStateMachine(targetOf(request), arnParam(request), machineParam(obj(await readJson(request)).form, true))));

export const DELETE = route(async (request) => {
  await deleteStateMachine(targetOf(request), arnParam(request));
  return new Response(null, { status: 204 });
});
