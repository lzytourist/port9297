import { route, targetOf } from "@/server/http";
import { deleteUser, getUser, iamNameParam } from "@/server/services/iam";

type Context = RouteContext<"/api/iam/users/[user]">;

export const GET = route(async (request, { params }: Context) => {
  return Response.json(await getUser(targetOf(request), iamNameParam((await params).user)));
});

export const DELETE = route(async (request, { params }: Context) => {
  await deleteUser(targetOf(request), iamNameParam((await params).user));
  return new Response(null, { status: 204 });
});
