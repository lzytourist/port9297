import { HttpError, readJson, route, targetOf } from "@/server/http";
import { formParam, obj } from "@/server/routes/ssm";
import { deleteParameters, listParameters, putParameter } from "@/server/services/ssm";

export const GET = route(async (request) => Response.json({ parameters: await listParameters(targetOf(request)) }));

/** Body: `{ form }` (Create parameter). */
export const POST = route(async (request) => {
  const f = formParam(obj(await readJson(request)).form, true);
  return Response.json(await putParameter(targetOf(request), f, true, false), { status: 201 });
});

/** Body: `{ names }`: Delete parameters. */
export const DELETE = route(async (request) => {
  const names = obj(await readJson(request)).names;
  if (!Array.isArray(names) || !names.length || names.some((n) => typeof n !== "string" || !n)) throw new HttpError(400, "ValidationException", "Choose the parameters to delete.");
  return Response.json(await deleteParameters(targetOf(request), names as string[]));
});
