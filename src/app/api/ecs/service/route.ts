import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj, queryParam } from "@/server/routes/containers";
import { deleteService, getService, updateService } from "@/server/services/ecs";

export const GET = route(async (request) => {
  const cluster = queryParam(request, "cluster", "cluster name");
  const service = queryParam(request, "service", "service name");
  return Response.json(await getService(targetOf(request), { cluster, service }));
});

export const PATCH = route(async (request) => {
  const body = obj(await readJson<unknown>(request));
  const cluster = (typeof body.cluster === "string" && body.cluster.trim()) || queryParam(request, "cluster", "cluster name");
  const service = (typeof body.service === "string" && body.service.trim()) || queryParam(request, "service", "service name");
  const desiredCount = typeof body.desiredCount === "number" ? Math.round(body.desiredCount) : undefined;
  if (desiredCount !== undefined && (desiredCount < 0 || desiredCount > 100)) {
    throw new HttpError(400, "ValidationException", "Desired tasks must be between 0 and 100.");
  }
  await updateService(targetOf(request), {
    cluster,
    service,
    desiredCount,
    taskDefinition: typeof body.taskDefinition === "string" ? body.taskDefinition.trim() || undefined : undefined,
    forceNewDeployment: body.forceNewDeployment === true,
  });
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  const cluster = queryParam(request, "cluster", "cluster name");
  const service = queryParam(request, "service", "service name");
  await deleteService(targetOf(request), { cluster, service });
  return new Response(null, { status: 204 });
});
