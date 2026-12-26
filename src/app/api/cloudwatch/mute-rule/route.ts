import { route, targetOf } from "@/server/http";
import { nameParam } from "@/server/routes/cloudwatch";
import { getMuteRule } from "@/server/services/cloudwatch";

export const GET = route(async (request) => Response.json(await getMuteRule(targetOf(request), nameParam(request))));
