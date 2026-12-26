import { HttpError, readJson, route, targetOf } from "@/server/http";
import { idsParam, launchParam, obj } from "@/server/routes/ec2";
import { changeState, launchInstances, listInstances, type StateAction } from "@/server/services/ec2";

export const GET = route(async (request) => Response.json({ instances: await listInstances(targetOf(request)) }));

/** Launch instances. Body: the launch wizard's form. */
export const POST = route(async (request) => Response.json(await launchInstances(targetOf(request), launchParam(obj(await readJson(request)).form))));

const ACTIONS: StateAction[] = ["start", "stop", "reboot", "terminate"];

/** Instance state. Body: `{ ids, action, skipOsShutdown }`. */
export const PUT = route(async (request) => {
  const v = obj(await readJson(request));
  const action = ACTIONS.find((a) => a === v.action);
  if (!action) throw new HttpError(400, "ValidationException", "Choose start, stop, reboot or terminate.");
  await changeState(targetOf(request), idsParam(v.ids, "i"), action, v.skipOsShutdown === true);
  return new Response(null, { status: 204 });
});
