import { readJson, route, targetOf } from "@/server/http";
import { machineParam, obj } from "@/server/routes/sfn";
import { createStateMachine, listStateMachines } from "@/server/services/sfn";

export const GET = route(async (request) => Response.json({ stateMachines: await listStateMachines(targetOf(request)) }));

/** Body: `{ form }`, the editor's definition and Config. */
export const POST = route(async (request) => Response.json(await createStateMachine(targetOf(request), machineParam(obj(await readJson(request)).form, false)), { status: 201 }));
