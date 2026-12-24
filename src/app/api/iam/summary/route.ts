import { route, targetOf } from "@/server/http";
import { accountSummary } from "@/server/services/iam";

export const GET = route(async (request) => Response.json(await accountSummary(targetOf(request))));
