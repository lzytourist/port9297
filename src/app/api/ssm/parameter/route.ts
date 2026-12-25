import { readJson, route, targetOf } from "@/server/http";
import { formParam, nameParam, obj } from "@/server/routes/ssm";
import { getParameter, putParameter } from "@/server/services/ssm";

/** `?name=`, and `&decrypt=1` to show a SecureString's value. */
export const GET = route(async (request) => {
  const decrypt = new URL(request.url).searchParams.get("decrypt") === "1";
  return Response.json(await getParameter(targetOf(request), nameParam(request), decrypt));
});

/** Body: `{ form }` (Edit parameter): a new version. The name and type come from the parameter. */
export const PUT = route(async (request) => {
  const t = targetOf(request);
  const name = nameParam(request);
  const current = await getParameter(t, name, false);
  const f = formParam({ ...obj(obj(await readJson(request)).form), name, type: current.type }, false);
  return Response.json(await putParameter(t, f, false, current.policies.length > 0));
});
