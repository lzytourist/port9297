import { HttpError, readJson, route, targetOf } from "@/server/http";
import { eventNameParam, listShareableEvents, saveShareableEvent } from "@/server/services/lambda-extras";
import { functionParam } from "@/server/services/lambda";

type Context = RouteContext<"/api/lambda/functions/[name]/test-events">;

/** Shareable test events, kept in the schema registry as the console does. */
export const GET = route(async (request, { params }: Context) => {
  const name = functionParam((await params).name);
  return Response.json({ events: await listShareableEvents(targetOf(request), name) });
});

/** Saves a shareable event. Body: `{ name, event }` with the event as JSON text. */
export const PUT = route(async (request, { params }: Context) => {
  const fn = functionParam((await params).name);
  const body = await readJson<{ name?: unknown; event?: unknown }>(request);
  let event: unknown;
  try {
    event = JSON.parse(String(body.event));
  } catch {
    throw new HttpError(400, "InvalidEvent", "The event must be valid JSON.");
  }
  await saveShareableEvent(targetOf(request), fn, eventNameParam(body.name), event);
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request, { params }: Context) => {
  const fn = functionParam((await params).name);
  const name = eventNameParam(new URL(request.url).searchParams.get("event"));
  await saveShareableEvent(targetOf(request), fn, name, null);
  return new Response(null, { status: 204 });
});
