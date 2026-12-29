import { route, targetOf } from "@/server/http";
import { queryParam } from "@/server/routes/containers";
import { getClusterMetrics } from "@/server/services/ecs";

export const GET = route(async (request) => {
  const params = new URL(request.url).searchParams;
  const clusterName = queryParam(request, "cluster", "cluster name");
  const rawHours = Number(params.get("hours") ?? "1");
  const hours = Number.isFinite(rawHours) && rawHours >= 1 && rawHours <= 168 ? rawHours : 1;
  return Response.json(await getClusterMetrics(targetOf(request), { clusterName, hours }));
});
