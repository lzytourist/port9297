import { readJson, route, targetOf } from "@/server/http";
import { createServiceParam } from "@/server/routes/containers";
import { createService } from "@/server/services/ecs";

export const POST = route(async (request) => {
  const body = await readJson<unknown>(request);
  return Response.json(await createService(targetOf(request), createServiceParam(body)), { status: 201 });
});
