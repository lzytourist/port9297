import { route, targetOf } from "@/server/http";
import { instanceIdParam } from "@/server/routes/ec2";
import { instanceMetrics } from "@/server/services/ec2";

/** `?id=&hours=&detailed=1`: the Monitoring tab's metrics. */
export const GET = route(async (request) => {
  const url = new URL(request.url);
  const hours = Math.min(Math.max(Number(url.searchParams.get("hours")) || 1, 1), 168);
  return Response.json(await instanceMetrics(targetOf(request), instanceIdParam(request), hours, url.searchParams.get("detailed") === "1"));
});
