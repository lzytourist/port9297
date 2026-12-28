import { route, targetOf } from "@/server/http";
import { hoursQueryParam, idQueryParam, kindParam } from "@/server/routes/rds";
import { getRdsMetrics } from "@/server/services/rds-extras";

export const GET = route(async (request) => {
  const params = new URL(request.url).searchParams;
  const kind = kindParam(params.get("kind"));
  const id = idQueryParam(request, "id", kind === "cluster" ? "DB cluster identifier" : "DB instance identifier");
  const hours = hoursQueryParam(request);
  return Response.json(await getRdsMetrics(targetOf(request), { kind, id, hours }));
});
