import { route, targetOf } from "@/server/http";
import { deleteTable, describeTable, tableParam } from "@/server/services/dynamodb";

type Context = RouteContext<"/api/dynamodb/tables/[table]">;

export const GET = route(async (request, { params }: Context) => {
  return Response.json(await describeTable(targetOf(request), tableParam((await params).table)));
});

export const DELETE = route(async (request, { params }: Context) => {
  await deleteTable(targetOf(request), tableParam((await params).table));
  return new Response(null, { status: 204 });
});
