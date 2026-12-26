import { route, targetOf } from "@/server/http";
import { nameParam } from "@/server/routes/cloudwatch";
import { getAlarm } from "@/server/services/cloudwatch";

export const GET = route(async (request) => Response.json(await getAlarm(targetOf(request), nameParam(request))));
