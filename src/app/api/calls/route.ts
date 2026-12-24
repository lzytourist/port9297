import { parsePort } from "@/server/emulator/config";
import { clearCalls, listCalls } from "@/server/recorder/recorder";
import { route } from "@/server/http";

/**
 * The API call log. `?port=` limits it to one emulator; `?after=<id>` returns only newer calls.
 * Newest last.
 */
export const GET = route(async (request) => {
  const url = new URL(request.url);
  const port = parsePort(url.searchParams.get("port")) ?? undefined;
  const after = url.searchParams.get("after");
  let calls = listCalls({ port });
  if (after) {
    const index = calls.findIndex((c) => c.id === after);
    if (index >= 0) calls = calls.slice(index + 1);
  }
  return Response.json({ calls });
});

/** Clears the log, for one emulator (`?port=`) or all. */
export const DELETE = route(async (request) => {
  const port = parsePort(new URL(request.url).searchParams.get("port")) ?? undefined;
  clearCalls(port);
  return new Response(null, { status: 204 });
});
