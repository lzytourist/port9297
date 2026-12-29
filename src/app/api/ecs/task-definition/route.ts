import { route, targetOf } from "@/server/http";
import { queryParam } from "@/server/routes/containers";
import { deregisterTaskDefinition, getTaskDefinition } from "@/server/services/ecs";

export const GET = route(async (request) =>
  Response.json(await getTaskDefinition(targetOf(request), queryParam(request, "id", "task definition"))),
);

export const DELETE = route(async (request) => {
  await deregisterTaskDefinition(targetOf(request), queryParam(request, "id", "task definition"));
  return new Response(null, { status: 204 });
});
