import { readJson, route, targetOf } from "@/server/http";
import { apiIdParam, corsParam, obj } from "@/server/routes/apigw";
import { setCors } from "@/server/services/apigw";

/** Body: `{ cors }` to configure CORS. */
export const PUT = route(async (request) => {
  await setCors(targetOf(request), apiIdParam(request), corsParam(obj(await readJson(request)).cors));
  return new Response(null, { status: 204 });
});

/** Clear: removes the CORS configuration. */
export const DELETE = route(async (request) => {
  await setCors(targetOf(request), apiIdParam(request), null);
  return new Response(null, { status: 204 });
});
