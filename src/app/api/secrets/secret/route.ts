import { HttpError, readJson, route, targetOf } from "@/server/http";
import { descriptionParam, nameParam, obj } from "@/server/routes/secrets";
import { getSecret, scheduleDeletion, updateSecret } from "@/server/services/secrets";
import { waitingPeriodError } from "@/lib/secrets";

/** `?name=`: the secret's details, versions, replicas and resource policy (not its value). */
export const GET = route(async (request) => Response.json(await getSecret(targetOf(request), nameParam(request))));

/** Body: `{ description }` (Edit description) or `{ kmsKeyId }` (Edit encryption key). */
export const PATCH = route(async (request) => {
  const v = obj(await readJson(request));
  const input: { description?: string; kmsKeyId?: string } = {};
  if ("description" in v) input.description = descriptionParam(v.description);
  if ("kmsKeyId" in v) {
    if (typeof v.kmsKeyId !== "string" || !v.kmsKeyId) throw new HttpError(400, "InvalidParameterException", "Choose an encryption key.");
    input.kmsKeyId = v.kmsKeyId;
  }
  await updateSecret(targetOf(request), nameParam(request), input);
  return new Response(null, { status: 204 });
});

/** `?name=&days=`: schedules deletion after the waiting period. */
export const DELETE = route(async (request) => {
  const days = new URL(request.url).searchParams.get("days") ?? "30";
  const problem = waitingPeriodError(days);
  if (problem) throw new HttpError(400, "InvalidParameterException", problem);
  return Response.json(await scheduleDeletion(targetOf(request), nameParam(request), Number(days)));
});
