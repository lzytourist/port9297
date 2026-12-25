import { readJson, route, targetOf } from "@/server/http";
import { apiIdParam, obj, queryParam, stageParam } from "@/server/routes/apigw";
import { createStage, deleteStage, listStages, updateStage } from "@/server/services/apigw";

export const GET = route(async (request) => Response.json({ stages: await listStages(targetOf(request), apiIdParam(request)) }));

/** Body: `{ form }`. */
export const POST = route(async (request) => {
  await createStage(targetOf(request), apiIdParam(request), stageParam(obj(await readJson(request)).form, true));
  return new Response(null, { status: 201 });
});

/** `?stage=`. Body: `{ form, hadLogging }`. */
export const PATCH = route(async (request) => {
  const v = obj(await readJson(request));
  await updateStage(targetOf(request), apiIdParam(request), queryParam(request, "stage", "a stage"), stageParam(v.form, false), v.hadLogging === true);
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  await deleteStage(targetOf(request), apiIdParam(request), queryParam(request, "stage", "a stage"));
  return new Response(null, { status: 204 });
});
