import { route, targetOf } from "@/server/http";
import { listStateMachines } from "@/server/services/sfn";

export const GET = route(async (request) => Response.json({ stateMachines: await listStateMachines(targetOf(request)) }));
