import { readJson, route, targetOf } from "@/server/http";
import { obj, stackIdQuery } from "@/server/routes/cloudformation";
import { detectStackDrift, listResourceDrifts } from "@/server/services/cloudformation";

export const GET = route(async (request) => Response.json({ drifts: await listResourceDrifts(targetOf(request), stackIdQuery(request)) }));

export const POST = route(async (request) => {
  const body = obj(await readJson<unknown>(request));
  const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : stackIdQuery(request);
  return Response.json(await detectStackDrift(targetOf(request), id));
});
