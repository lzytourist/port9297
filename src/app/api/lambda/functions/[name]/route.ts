import { route, targetOf } from "@/server/http";
import { deleteFunction, functionParam, getFunction } from "@/server/services/lambda";

type Context = RouteContext<"/api/lambda/functions/[name]">;

export const GET = route(async (request, { params }: Context) => {
  return Response.json(await getFunction(targetOf(request), functionParam((await params).name)));
});

export const DELETE = route(async (request, { params }: Context) => {
  await deleteFunction(targetOf(request), functionParam((await params).name));
  return new Response(null, { status: 204 });
});
