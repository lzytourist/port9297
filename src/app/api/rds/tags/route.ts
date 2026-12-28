import { readJson, route, targetOf } from "@/server/http";
import { arnParam, obj, rdsTagsParam } from "@/server/routes/rds";
import { updateRdsTags } from "@/server/services/rds";

export const PUT = route(async (request) => {
  const body = obj(await readJson<unknown>(request));
  await updateRdsTags(targetOf(request), arnParam(body.arn), rdsTagsParam(body.tags));
  return new Response(null, { status: 204 });
});
