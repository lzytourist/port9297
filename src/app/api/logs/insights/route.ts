import { HttpError, readJson, route, targetOf } from "@/server/http";
import { logGroupParam, runInsightsQuery } from "@/server/services/logs";

/** Runs a Logs Insights query. Body: `{ groups, query, startTime, endTime }` (times in seconds). */
export const POST = route(async (request) => {
  const body = await readJson<Record<string, unknown>>(request);
  if (!Array.isArray(body.groups) || body.groups.length === 0 || body.groups.length > 50) {
    throw new HttpError(400, "InvalidGroups", "Choose 1 to 50 log groups.");
  }
  if (typeof body.query !== "string" || !body.query.trim() || body.query.length > 10000) {
    throw new HttpError(400, "InvalidQuery", "Enter a query.");
  }
  const startTime = Number(body.startTime);
  const endTime = Number(body.endTime);
  if (!Number.isInteger(startTime) || !Number.isInteger(endTime) || startTime > endTime) {
    throw new HttpError(400, "InvalidTime", "Invalid time range.");
  }
  return Response.json(
    await runInsightsQuery(targetOf(request), {
      groups: body.groups.map(logGroupParam),
      query: body.query,
      startTime,
      endTime,
    }),
  );
});
