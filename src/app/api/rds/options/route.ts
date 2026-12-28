import { route, targetOf } from "@/server/http";
import { listCreateOptions } from "@/server/services/rds";

export const GET = route(async (request) => Response.json(await listCreateOptions(targetOf(request))));
