import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj, queryParam, tagsParam } from "@/server/routes/containers";
import { deleteCluster, getCluster, updateCluster } from "@/server/services/ecs";

export const GET = route(async (request) =>
  Response.json(await getCluster(targetOf(request), queryParam(request, "name", "cluster name"))),
);

export const PATCH = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const name = (typeof body.name === "string" && body.name.trim()) || queryParam(request, "name", "cluster name");

  if (body.kind === "settings") {
    const capacityProviders = Array.isArray(body.capacityProviders)
      ? body.capacityProviders.filter((p): p is string => p === "FARGATE" || p === "FARGATE_SPOT")
      : undefined;
    await updateCluster(t, {
      name,
      kind: "settings",
      containerInsights: body.containerInsights === true,
      capacityProviders,
    });
    return new Response(null, { status: 204 });
  }
  if (body.kind === "tags") {
    await updateCluster(t, { name, kind: "tags", tags: tagsParam(body.tags) });
    return new Response(null, { status: 204 });
  }
  throw new HttpError(400, "ValidationException", "Unsupported ECS cluster update kind.");
});

export const DELETE = route(async (request) => {
  await deleteCluster(targetOf(request), queryParam(request, "name", "cluster name"));
  return new Response(null, { status: 204 });
});
