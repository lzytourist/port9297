import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj, queryParam } from "@/server/routes/events";
import { setBusPolicy } from "@/server/services/events";
import { busPolicyError } from "@/lib/events";

/** Body: `{ policy }`; an empty policy removes every permission. */
export const PUT = route(async (request) => {
  const policy = String(obj(await readJson(request)).policy ?? "");
  const problem = busPolicyError(policy);
  if (problem) throw new HttpError(400, "ValidationException", problem);
  await setBusPolicy(targetOf(request), queryParam(request, "name", "an event bus"), policy);
  return new Response(null, { status: 204 });
});
