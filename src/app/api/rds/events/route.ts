import { route, targetOf } from "@/server/http";
import { eventsQueryParam } from "@/server/routes/rds";
import { listEvents } from "@/server/services/rds-extras";

export const GET = route(async (request) => Response.json({ events: await listEvents(targetOf(request), eventsQueryParam(request)) }));
