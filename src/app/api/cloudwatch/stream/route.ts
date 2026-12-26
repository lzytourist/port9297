import { route, targetOf } from "@/server/http";
import { nameParam } from "@/server/routes/cloudwatch";
import { getMetricStream } from "@/server/services/cloudwatch";

export const GET = route(async (request) => Response.json(await getMetricStream(targetOf(request), nameParam(request))));
