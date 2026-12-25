import { readJson, route, targetOf } from "@/server/http";
import { apiIdParam, obj, tagsParam } from "@/server/routes/apigw";
import { setApiTags } from "@/server/services/apigw";

export const PUT = route(async (request) => {
  await setApiTags(targetOf(request), apiIdParam(request), tagsParam(obj(await readJson(request)).tags));
  return new Response(null, { status: 204 });
});
