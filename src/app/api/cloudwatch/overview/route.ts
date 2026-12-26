import { route, targetOf } from "@/server/http";
import { overview } from "@/server/services/cloudwatch";

export const GET = route(async (request) => Response.json(await overview(targetOf(request))));
