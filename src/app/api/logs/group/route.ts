import { readJson, route, targetOf } from "@/server/http";
import { deleteLogGroup, getLogGroup, logGroupParam, retentionParam, setRetention } from "@/server/services/logs";

// Log group names contain slashes, so they travel as ?name= rather than in the path.
const nameOf = (request: Request) => logGroupParam(new URL(request.url).searchParams.get("name"));

export const GET = route(async (request) => {
  return Response.json(await getLogGroup(targetOf(request), nameOf(request)));
});

/** Changes retention. Body: `{ retentionDays }`, where null means never expire. */
export const PATCH = route(async (request) => {
  const { retentionDays } = await readJson<{ retentionDays?: unknown }>(request);
  await setRetention(targetOf(request), nameOf(request), retentionParam(retentionDays));
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  await deleteLogGroup(targetOf(request), nameOf(request));
  return new Response(null, { status: 204 });
});
