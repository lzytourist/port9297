import { route, targetOf } from "@/server/http";
import { nameParam } from "@/server/routes/cloudwatch";
import { parentAlarms } from "@/server/services/cloudwatch";

export const GET = route(async (request) => Response.json({ alarms: await parentAlarms(targetOf(request), nameParam(request)) }));
