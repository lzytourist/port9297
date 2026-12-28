import { HttpError, route, targetOf } from "@/server/http";
import { getAsgMetrics } from "@/server/services/autoscaling";
import { getElbMetrics } from "@/server/services/elb";

export const GET = route(async (request) => {
  const t = targetOf(request);
  const params = new URL(request.url).searchParams;
  const kind = params.get("kind");
  const id = params.get("id")?.trim() ?? "";
  const rawHours = Number(params.get("hours") ?? "1");
  const hours = Number.isFinite(rawHours) && rawHours >= 1 && rawHours <= 168 ? rawHours : 1;
  if (!id) throw new HttpError(400, "ValidationException", "Specify resource id.");
  if (kind === "asg") return Response.json(await getAsgMetrics(t, { name: id, hours }));
  if (kind === "alb" || kind === "nlb") {
    return Response.json(await getElbMetrics(t, { arn: id, type: kind === "nlb" ? "network" : "application", hours }));
  }
  throw new HttpError(400, "ValidationException", 'Specify kind "alb", "nlb", or "asg".');
});
