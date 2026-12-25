import { route, targetOf } from "@/server/http";
import { queueNameParam } from "@/server/routes/sqs";
import { queueMetrics } from "@/server/services/sqs";

/** The Monitoring tab's metrics. `?hours=1|3|12|24|72|168`. */
export const GET = route(async (request, { params }: RouteContext<"/api/sqs/queues/[queue]/metrics">) => {
  const hours = Number(new URL(request.url).searchParams.get("hours") ?? 3);
  const allowed = [1, 3, 12, 24, 72, 168];
  return Response.json(await queueMetrics(targetOf(request), queueNameParam((await params).queue), allowed.includes(hours) ? hours : 3));
});
