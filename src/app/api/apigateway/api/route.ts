import { readJson, route, targetOf } from "@/server/http";
import { apiIdParam, apiSettingsParam } from "@/server/routes/apigw";
import { deleteApi, getApi, updateApi } from "@/server/services/apigw";

export const GET = route(async (request) => Response.json(await getApi(targetOf(request), apiIdParam(request))));

/** Body: `{ name, description, ipAddressType, disableDefaultEndpoint }` (Edit API details). */
export const PATCH = route(async (request) => {
  await updateApi(targetOf(request), apiIdParam(request), apiSettingsParam(await readJson(request)));
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  await deleteApi(targetOf(request), apiIdParam(request));
  return new Response(null, { status: 204 });
});
