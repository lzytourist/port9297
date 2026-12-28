import { readJson, route, targetOf } from "@/server/http";
import { obj, stackIdQuery, stackPolicyBodyParam } from "@/server/routes/cloudformation";
import { getStackPolicy, setStackPolicy } from "@/server/services/cloudformation";

export const GET = route(async (request) => Response.json(await getStackPolicy(targetOf(request), stackIdQuery(request))));

export const PUT = route(async (request) => {
  const body = obj(await readJson<unknown>(request));
  const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : stackIdQuery(request);
  await setStackPolicy(targetOf(request), id, stackPolicyBodyParam(body.policyBody));
  return new Response(null, { status: 204 });
});
