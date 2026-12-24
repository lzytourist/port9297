import { HttpError, readJson, route, targetOf } from "@/server/http";
import { functionParam, invokeFunction, qualifierParam } from "@/server/services/lambda";

/** Runs the function with a test event, like the console's Test button. Body: `{ event, qualifier? }`. */
export const POST = route(async (request, { params }: RouteContext<"/api/lambda/functions/[name]/invoke">) => {
  const name = functionParam((await params).name);
  const { event, qualifier } = await readJson<{ event?: unknown; qualifier?: unknown }>(request);
  if (typeof event !== "string") throw new HttpError(400, "InvalidEvent", "Send the event as JSON text.");
  try {
    JSON.parse(event);
  } catch {
    throw new HttpError(400, "InvalidEvent", "The event must be valid JSON.");
  }
  const q = qualifierParam(typeof qualifier === "string" ? qualifier : null);
  return Response.json(await invokeFunction(targetOf(request), name, event, q));
});
