import { readJson, route, targetOf } from "@/server/http";
import { apiIdParam, authorizerParam, obj, queryParam } from "@/server/routes/apigw";
import { createAuthorizer, deleteAuthorizer, listAuthorizers, updateAuthorizer } from "@/server/services/apigw";

export const GET = route(async (request) => Response.json({ authorizers: await listAuthorizers(targetOf(request), apiIdParam(request)) }));

export const POST = route(async (request) => Response.json(await createAuthorizer(targetOf(request), apiIdParam(request), authorizerParam(obj(await readJson(request)).form)), { status: 201 }));

/** `?authorizer=`. Body: `{ form }`. */
export const PATCH = route(async (request) => {
  await updateAuthorizer(targetOf(request), apiIdParam(request), queryParam(request, "authorizer", "an authorizer"), authorizerParam(obj(await readJson(request)).form));
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  await deleteAuthorizer(targetOf(request), apiIdParam(request), queryParam(request, "authorizer", "an authorizer"));
  return new Response(null, { status: 204 });
});
