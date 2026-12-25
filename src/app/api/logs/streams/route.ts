import { readJson, route, targetOf } from "@/server/http";
import { logGroupParam, logStreamParam, obj } from "@/server/routes/logs";
import { createLogStream, deleteLogStream, listLogStreams } from "@/server/services/logs";

/** `?group=&prefix=&token=`: one page of streams, most recent first (or by name prefix). */
export const GET = route(async (request) => {
  const params = new URL(request.url).searchParams;
  return Response.json(
    await listLogStreams(targetOf(request), logGroupParam(params.get("group")), { prefix: params.get("prefix") || undefined, nextToken: params.get("token") || undefined }),
  );
});

/** Body: `{ group, stream }`. */
export const POST = route(async (request) => {
  const body = obj(await readJson(request));
  await createLogStream(targetOf(request), logGroupParam(body.group), logStreamParam(body.stream));
  return new Response(null, { status: 201 });
});

/** Body: `{ group, streams }`: deletes each stream. */
export const DELETE = route(async (request) => {
  const body = obj(await readJson(request));
  const group = logGroupParam(body.group);
  const streams = (Array.isArray(body.streams) ? body.streams : []).map(logStreamParam);
  for (const s of streams) await deleteLogStream(targetOf(request), group, s);
  return new Response(null, { status: 204 });
});
