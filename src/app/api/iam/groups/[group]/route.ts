import { route, targetOf } from "@/server/http";
import { deleteGroup, getGroup, iamNameParam } from "@/server/services/iam";

type Context = RouteContext<"/api/iam/groups/[group]">;

export const GET = route(async (request, { params }: Context) =>
  Response.json(await getGroup(targetOf(request), iamNameParam((await params).group, 128))),
);

export const DELETE = route(async (request, { params }: Context) => {
  await deleteGroup(targetOf(request), iamNameParam((await params).group, 128));
  return new Response(null, { status: 204 });
});
