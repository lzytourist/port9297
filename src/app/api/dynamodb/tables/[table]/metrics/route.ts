import { route, targetOf } from "@/server/http";
import { tableParam } from "@/server/services/dynamodb";
import { tableMetrics } from "@/server/services/dynamodb-extras";

/** The Monitor tab's metrics. `?hours=1|3|12|24|72|168`. */
export const GET = route(async (request, { params }: RouteContext<"/api/dynamodb/tables/[table]/metrics">) => {
  const hours = Number(new URL(request.url).searchParams.get("hours") ?? 3);
  const allowed = [1, 3, 12, 24, 72, 168];
  return Response.json(await tableMetrics(targetOf(request), tableParam((await params).table), allowed.includes(hours) ? hours : 3));
});
