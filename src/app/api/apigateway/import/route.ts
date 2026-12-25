import { readJson, route, targetOf } from "@/server/http";
import { definitionParam, obj } from "@/server/routes/apigw";
import { importApi } from "@/server/services/apigw";

/** Body: `{ body, failOnWarnings }`: an OpenAPI 3 definition. */
export const POST = route(async (request) => {
  const v = obj(await readJson(request));
  return Response.json(await importApi(targetOf(request), definitionParam(v.body), v.failOnWarnings === true), { status: 201 });
});
