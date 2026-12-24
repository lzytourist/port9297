import { route, targetOf } from "@/server/http";
import { deleteRole, getRole, iamNameParam } from "@/server/services/iam";

type Context = RouteContext<"/api/iam/roles/[role]">;

export const GET = route(async (request, { params }: Context) => {
  return Response.json(await getRole(targetOf(request), iamNameParam((await params).role)));
});

export const DELETE = route(async (request, { params }: Context) => {
  await deleteRole(targetOf(request), iamNameParam((await params).role));
  return new Response(null, { status: 204 });
});
