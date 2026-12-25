import { HttpError, readJson, route, targetOf } from "@/server/http";
import { apiIdParam, obj, queryParam, routeParam } from "@/server/routes/apigw";
import { createRoute, deleteRoute, listRoutes, updateRoute } from "@/server/services/apigw";

export const GET = route(async (request) => Response.json({ routes: await listRoutes(targetOf(request), apiIdParam(request)) }));

/** Body: `{ method, path }` (Create a route). */
export const POST = route(async (request) => {
  const { method, path } = routeParam(await readJson(request));
  return Response.json(await createRoute(targetOf(request), apiIdParam(request), method, path), { status: 201 });
});

/**
 * `?route=`. Body: `{ method, path }` to edit the route, `{ integrationId }` to attach or detach (null) an integration,
 * or `{ authorizerId, authorizerType }` to attach or detach (null) an authorizer.
 */
export const PATCH = route(async (request) => {
  const v = obj(await readJson(request));
  const input: Parameters<typeof updateRoute>[3] = {};
  if ("path" in v) Object.assign(input, routeParam(v));
  if ("integrationId" in v) input.integrationId = typeof v.integrationId === "string" && v.integrationId ? v.integrationId : null;
  if ("authorizerId" in v) {
    input.authorizerId = typeof v.authorizerId === "string" && v.authorizerId ? v.authorizerId : null;
    input.authorizerType = String(v.authorizerType ?? "");
  }
  if (!Object.keys(input).length) throw new HttpError(400, "BadRequestException", "Nothing to change.");
  await updateRoute(targetOf(request), apiIdParam(request), queryParam(request, "route", "a route"), input);
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  await deleteRoute(targetOf(request), apiIdParam(request), queryParam(request, "route", "a route"));
  return new Response(null, { status: 204 });
});
