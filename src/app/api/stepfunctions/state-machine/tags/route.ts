import { readJson, route, targetOf } from "@/server/http";
import { arnParam, obj, tagsParam } from "@/server/routes/sfn";
import { setTags } from "@/server/services/sfn";

export const PUT = route(async (request) => {
  await setTags(targetOf(request), arnParam(request), tagsParam(obj(await readJson(request)).tags));
  return new Response(null, { status: 204 });
});
