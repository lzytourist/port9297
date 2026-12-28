import { route, targetOf } from "@/server/http";
import { rdsDashboard } from "@/server/services/rds";

export const GET = route(async (request) => Response.json(await rdsDashboard(targetOf(request))));
