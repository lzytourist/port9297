import { HttpError, readJson, route, targetOf } from "@/server/http";
import { functionParam, invokeFunction } from "@/server/services/lambda";

/** Runs the function with a test event. Body: `{ event: "<JSON text>" }`. */
export const POST = route(async (request, { params }: RouteContext<"/api/lambda/functions/[name]/invoke">) => {
  const name = functionParam((await params).name);
  const { event = "{}" } = await readJson<{ event?: unknown }>(request);
  if (typeof event !== "string") throw new HttpError(400, "InvalidEvent", "The event must be JSON text.");
  try {
    JSON.parse(event);
  } catch {
    throw new HttpError(400, "InvalidEvent", "The event isn't valid JSON.");
  }
  return Response.json(await invokeFunction(targetOf(request), name, event));
});
