import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj } from "@/server/routes/events";
import { testPattern } from "@/server/services/events";
import { eventPatternError, parseObject } from "@/lib/events";

/** Body: `{ pattern, event }`: does the event match the pattern? */
export const POST = route(async (request) => {
  const v = obj(await readJson(request));
  const pattern = String(v.pattern ?? "");
  const event = String(v.event ?? "");
  const problem = eventPatternError(pattern) ?? (parseObject(event).error ? `Sample event: ${parseObject(event).error}` : null);
  if (problem) throw new HttpError(400, "ValidationException", problem);
  return Response.json(await testPattern(targetOf(request), pattern, event));
});
