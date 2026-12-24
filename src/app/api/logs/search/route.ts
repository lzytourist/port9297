import { HttpError, readJson, route, targetOf } from "@/server/http";
import { filterLogEvents, logGroupParam } from "@/server/services/logs";

/** Searches a whole group. Body: `{ group, pattern?, startTime?, nextToken? }`. */
export const POST = route(async (request) => {
  const body = await readJson<Record<string, unknown>>(request);
  const pattern = body.pattern === undefined ? undefined : String(body.pattern);
  if (pattern && pattern.length > 1024) throw new HttpError(400, "InvalidPattern", "Filter patterns are at most 1024 characters.");
  const startTime = body.startTime === undefined ? undefined : Number(body.startTime);
  if (startTime !== undefined && !Number.isFinite(startTime)) throw new HttpError(400, "InvalidTime", "Invalid start time.");
  return Response.json(
    await filterLogEvents(targetOf(request), logGroupParam(body.group), {
      pattern,
      startTime,
      nextToken: typeof body.nextToken === "string" ? body.nextToken : undefined,
    }),
  );
});
