import { readJson, route, targetOf } from "@/server/http";
import { arnParam, obj, startParam, statusParam } from "@/server/routes/sfn";
import { listExecutions, startExecution } from "@/server/services/sfn";

/** `?arn=&status=`. */
export const GET = route(async (request) => Response.json({ executions: await listExecutions(targetOf(request), arnParam(request), statusParam(request)) }));

/** `?arn=` of the state machine, version or alias. Body: `{ name, input }`. */
export const POST = route(async (request) => {
  const { name, input } = startParam(obj(await readJson(request)));
  return Response.json({ arn: await startExecution(targetOf(request), arnParam(request), name, input) }, { status: 201 });
});
