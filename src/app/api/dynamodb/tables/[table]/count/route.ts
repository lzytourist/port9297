import { route, targetOf } from "@/server/http";
import { countItems, tableParam } from "@/server/services/dynamodb";

/** Counts the table's items with a scan. */
export const POST = route(async (request, { params }: RouteContext<"/api/dynamodb/tables/[table]/count">) => {
  return Response.json(await countItems(targetOf(request), tableParam((await params).table)));
});
