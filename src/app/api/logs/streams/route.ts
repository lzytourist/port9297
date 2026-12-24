import { readJson, route, targetOf } from "@/server/http";
import {
  createLogStream,
  deleteLogStream,
  listLogStreams,
  logGroupParam,
  logStreamParam,
} from "@/server/services/logs";

/** `?group=&token=`: one page of streams, most recent first. */
export const GET = route(async (request) => {
  const params = new URL(request.url).searchParams;
  return Response.json(
    await listLogStreams(targetOf(request), logGroupParam(params.get("group")), params.get("token") || undefined),
  );
});

/** Body: `{ group, stream }`. */
export const POST = route(async (request) => {
  const body = await readJson<{ group?: unknown; stream?: unknown }>(request);
  await createLogStream(targetOf(request), logGroupParam(body.group), logStreamParam(body.stream));
  return new Response(null, { status: 201 });
});

/** `?group=&stream=`. */
export const DELETE = route(async (request) => {
  const params = new URL(request.url).searchParams;
  await deleteLogStream(targetOf(request), logGroupParam(params.get("group")), logStreamParam(params.get("stream")));
  return new Response(null, { status: 204 });
});
