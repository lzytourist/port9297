import { HttpError, readJson, route, targetOf } from "@/server/http";
import { permissionParam } from "@/server/routes/lambda";
import { addPermission, functionParam, removePermission } from "@/server/services/lambda";

type Context = RouteContext<"/api/lambda/functions/[name]/permissions">;

/** "Add permissions": a statement on the function's resource-based policy. */
export const POST = route(async (request, { params }: Context) => {
  const name = functionParam((await params).name);
  await addPermission(targetOf(request), name, permissionParam(await readJson(request)));
  return new Response(null, { status: 201 });
});

export const DELETE = route(async (request, { params }: Context) => {
  const name = functionParam((await params).name);
  const sid = new URL(request.url).searchParams.get("sid");
  if (!sid) throw new HttpError(400, "InvalidStatementId", "Choose a statement.");
  await removePermission(targetOf(request), name, sid);
  return new Response(null, { status: 204 });
});
