import { route, targetOf } from "@/server/http";
import { deleteFunction, functionParam, getFunction, qualifierParam } from "@/server/services/lambda";

type Context = RouteContext<"/api/lambda/functions/[name]">;

/** The function (or `?qualifier=` version or alias) with its code files. */
export const GET = route(async (request, { params }: Context) => {
  const name = functionParam((await params).name);
  const qualifier = qualifierParam(new URL(request.url).searchParams.get("qualifier"));
  return Response.json(await getFunction(targetOf(request), name, qualifier));
});

/** Deletes the function, or one published version with `?qualifier=`. */
export const DELETE = route(async (request, { params }: Context) => {
  const name = functionParam((await params).name);
  const qualifier = qualifierParam(new URL(request.url).searchParams.get("qualifier"));
  await deleteFunction(targetOf(request), name, qualifier);
  return new Response(null, { status: 204 });
});
