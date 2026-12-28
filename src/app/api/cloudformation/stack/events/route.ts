import { route, targetOf } from "@/server/http";
import { stackIdQuery } from "@/server/routes/cloudformation";
import { listStackEvents } from "@/server/services/cloudformation";

export const GET = route(async (request) => Response.json({ events: await listStackEvents(targetOf(request), stackIdQuery(request)) }));
