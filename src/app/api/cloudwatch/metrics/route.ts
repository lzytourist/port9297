import { route, targetOf } from "@/server/http";
import { listMetrics } from "@/server/services/cloudwatch";

export const GET = route(async (request) => Response.json({ metrics: await listMetrics(targetOf(request)) }));
