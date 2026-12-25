import { HttpError, readJson, route, targetOf } from "@/server/http";
import { labelsParam, nameParam, obj } from "@/server/routes/ssm";
import { setLabels } from "@/server/services/ssm";

/** Body: `{ version, labels }`: the full set of labels for that version (Manage labels). */
export const PUT = route(async (request) => {
  const v = obj(await readJson(request));
  if (typeof v.version !== "number" || !Number.isInteger(v.version) || v.version < 1) throw new HttpError(400, "ValidationException", "Choose a version.");
  return Response.json(await setLabels(targetOf(request), nameParam(request), v.version, labelsParam(v.labels)));
});
