import { HttpError, readJson, route, targetOf } from "@/server/http";
import { logGroupParam, obj } from "@/server/routes/logs";
import { runInsightsQuery } from "@/server/services/logs";

/** Runs a query. Body: `{ groups, query, startTime, endTime }` (epoch seconds). */
export const POST = route(async (request) => {
  const body = obj(await readJson(request));
  const groups = (Array.isArray(body.groups) ? body.groups : []).map(logGroupParam);
  if (!groups.length || groups.length > 50) throw new HttpError(400, "InvalidParameterException", "Select 1 to 50 log groups.");
  const query = typeof body.query === "string" ? body.query : "";
  if (!query.trim() || query.length > 10000) throw new HttpError(400, "InvalidParameterException", "Enter a query of up to 10,000 characters.");
  const startTime = Number(body.startTime);
  const endTime = Number(body.endTime);
  if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || startTime >= endTime) throw new HttpError(400, "InvalidParameterException", "Choose a valid time range.");
  return Response.json(await runInsightsQuery(targetOf(request), { groups, query, startTime: Math.floor(startTime), endTime: Math.ceil(endTime) }));
});
