import { readJson, route, targetOf } from "@/server/http";
import { keyIdParam, obj, rotationPeriodParam } from "@/server/routes/kms";
import { rotateNow, setRotation } from "@/server/services/kms";

/** Body: `{ enabled, periodDays }` (Automatic key rotation: Edit). */
export const PUT = route(async (request) => {
  const v = obj(await readJson(request));
  const enabled = v.enabled === true;
  await setRotation(targetOf(request), keyIdParam(request), enabled, enabled ? rotationPeriodParam(v.periodDays) : 365);
  return new Response(null, { status: 204 });
});

/** Rotate now (on-demand rotation). */
export const POST = route(async (request) => {
  await rotateNow(targetOf(request), keyIdParam(request));
  return new Response(null, { status: 204 });
});
