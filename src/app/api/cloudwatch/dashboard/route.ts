import { route, targetOf } from "@/server/http";
import { nameParam } from "@/server/routes/cloudwatch";
import { getDashboard } from "@/server/services/cloudwatch";

export const GET = route(async (request) => Response.json(await getDashboard(targetOf(request), nameParam(request))));
