import { readJson, route, targetOf } from "@/server/http";
import { apiIdParam, integrationParam, obj, queryParam } from "@/server/routes/apigw";
import { createIntegration, deleteIntegration, listIntegrations, updateIntegration } from "@/server/services/apigw";

export const GET = route(async (request) => Response.json({ integrations: await listIntegrations(targetOf(request), apiIdParam(request)) }));

/** Body: `{ form }`. */
export const POST = route(async (request) => {
  const id = await createIntegration(targetOf(request), apiIdParam(request), integrationParam(obj(await readJson(request)).form));
  return Response.json({ id }, { status: 201 });
});

/** `?integration=`. Body: `{ form }`. */
export const PATCH = route(async (request) => {
  await updateIntegration(targetOf(request), apiIdParam(request), queryParam(request, "integration", "an integration"), integrationParam(obj(await readJson(request)).form));
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  await deleteIntegration(targetOf(request), apiIdParam(request), queryParam(request, "integration", "an integration"));
  return new Response(null, { status: 204 });
});
