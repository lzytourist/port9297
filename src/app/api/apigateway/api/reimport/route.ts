import { readJson, route, targetOf } from "@/server/http";
import { apiIdParam, definitionParam, obj } from "@/server/routes/apigw";
import { reimportApi } from "@/server/services/apigw";

/** Body: `{ body, failOnWarnings }`: replaces the API with the definition. */
export const PUT = route(async (request) => {
  const v = obj(await readJson(request));
  await reimportApi(targetOf(request), apiIdParam(request), definitionParam(v.body), v.failOnWarnings === true);
  return new Response(null, { status: 204 });
});
