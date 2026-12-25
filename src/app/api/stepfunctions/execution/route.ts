import { HttpError, readJson, route, targetOf } from "@/server/http";
import { arnParam, obj, textParam } from "@/server/routes/sfn";
import { getExecution, redriveExecution, stopExecution } from "@/server/services/sfn";

export const GET = route(async (request) => Response.json(await getExecution(targetOf(request), arnParam(request, "arn", "an execution"))));

/** Body: `{ action: "stop", error, cause }` or `{ action: "redrive" }`. */
export const POST = route(async (request) => {
  const arn = arnParam(request, "arn", "an execution");
  const v = obj(await readJson(request));
  if (v.action === "stop") await stopExecution(targetOf(request), arn, textParam(v.error, "error", 256), textParam(v.cause, "cause", 32768));
  else if (v.action === "redrive") await redriveExecution(targetOf(request), arn);
  else throw new HttpError(400, "ValidationException", "Choose stop or redrive.");
  return new Response(null, { status: 204 });
});
