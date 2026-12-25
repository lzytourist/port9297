import { readJson, route, targetOf } from "@/server/http";
import { savedQueryParam } from "@/server/routes/logs";
import { deleteSavedQuery, listSavedQueries, queryHistory, saveQuery } from "@/server/services/logs";

/** Saved queries, or `?history=1` for recent queries. */
export const GET = route(async (request) => {
  const t = targetOf(request);
  if (new URL(request.url).searchParams.get("history") === "1") return Response.json({ history: await queryHistory(t) });
  return Response.json({ queries: await listSavedQueries(t) });
});

/** Body: `{ id?, name, query, groups }`. */
export const POST = route(async (request) => Response.json(await saveQuery(targetOf(request), savedQueryParam(await readJson(request))), { status: 201 }));

/** `?id=`. */
export const DELETE = route(async (request) => {
  await deleteSavedQuery(targetOf(request), new URL(request.url).searchParams.get("id") ?? "");
  return new Response(null, { status: 204 });
});
