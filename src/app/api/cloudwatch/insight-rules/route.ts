import { route, targetOf } from "@/server/http";
import { listInsightRules } from "@/server/services/logs";

/** Every Contributor Insights rule over log groups in the Region. */
export const GET = route(async (request) => Response.json({ rules: await listInsightRules(targetOf(request)) }));
