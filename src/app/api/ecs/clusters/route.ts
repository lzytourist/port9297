import { readJson, route, targetOf } from "@/server/http";
import { createClusterParam } from "@/server/routes/containers";
import { createCluster, listClusters } from "@/server/services/ecs";

export const GET = route(async (request) => Response.json({ clusters: await listClusters(targetOf(request)) }));

export const POST = route(async (request) => {
  const body = await readJson<unknown>(request);
  return Response.json(await createCluster(targetOf(request), createClusterParam(body)), { status: 201 });
});
