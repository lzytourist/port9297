import { HttpError, readJson, route, targetOf } from "@/server/http";
import { aliasParam } from "@/server/routes/lambda";
import { deleteAlias, functionParam, listAliases, saveAlias } from "@/server/services/lambda";

type Context = RouteContext<"/api/lambda/functions/[name]/aliases">;

export const GET = route(async (request, { params }: Context) => {
  const name = functionParam((await params).name);
  return Response.json({ aliases: await listAliases(targetOf(request), name) });
});

/** Creates an alias, or with `exists: true` saves changes to it. */
export const PUT = route(async (request, { params }: Context) => {
  const name = functionParam((await params).name);
  const body = await readJson<{ alias?: unknown; exists?: unknown }>(request);
  await saveAlias(targetOf(request), name, aliasParam(body.alias), body.exists === true);
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request, { params }: Context) => {
  const name = functionParam((await params).name);
  const alias = new URL(request.url).searchParams.get("alias");
  if (!alias) throw new HttpError(400, "InvalidAlias", "Choose an alias.");
  await deleteAlias(targetOf(request), name, alias);
  return new Response(null, { status: 204 });
});
