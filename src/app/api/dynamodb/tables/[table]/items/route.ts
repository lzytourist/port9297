import { itemError, type Item } from "@/lib/dynamodb";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { deleteItems, describeTable, putItem, tableParam } from "@/server/services/dynamodb";

type Context = RouteContext<"/api/dynamodb/tables/[table]/items">;

/** Saves an item. Body: `{ item: <DynamoDB JSON>, mode: "create" | "replace" }`. */
export const PUT = route(async (request, { params }: Context) => {
  const table = tableParam((await params).table);
  const target = targetOf(request);
  const { item, mode } = await readJson<{ item?: unknown; mode?: unknown }>(request);
  const info = await describeTable(target, table);
  const problem = itemError(item, [info.partitionKey!, ...(info.sortKey ? [info.sortKey] : [])]);
  if (problem) throw new HttpError(400, "InvalidItem", problem);
  await putItem(target, table, item as Item, mode === "replace" ? "replace" : "create");
  return new Response(null, { status: 204 });
});

/** Deletes items by key. Body: `{ keys: [<key in DynamoDB JSON>, …] }`. */
export const DELETE = route(async (request, { params }: Context) => {
  const table = tableParam((await params).table);
  const { keys } = await readJson<{ keys?: unknown }>(request);
  if (!Array.isArray(keys) || keys.length === 0 || keys.some((k) => !k || typeof k !== "object")) {
    throw new HttpError(400, "InvalidKeys", "Select the items to delete.");
  }
  return Response.json(await deleteItems(targetOf(request), table, keys as Item[]));
});
