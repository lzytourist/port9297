import { itemError, type Item } from "@/lib/dynamodb";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { deleteItems, describeTable, getItem, putItem, tableParam } from "@/server/services/dynamodb";

type Context = RouteContext<"/api/dynamodb/tables/[table]/items">;

function keyQuery(url: URL): Item {
  try {
    const key = JSON.parse(url.searchParams.get("key") ?? "");
    if (key && typeof key === "object" && !Array.isArray(key)) return key as Item;
  } catch {}
  throw new HttpError(400, "InvalidKey", "Send the item's key as DynamoDB JSON.");
}

/** Reads one item. `?key=<key in DynamoDB JSON>`. */
export const GET = route(async (request, { params }: Context) => {
  const item = await getItem(targetOf(request), tableParam((await params).table), keyQuery(new URL(request.url)));
  if (!item) throw new HttpError(404, "ItemNotFound", "The item doesn't exist. It may have been deleted.");
  return Response.json({ item });
});

/** Saves an item. Body: `{ item: <DynamoDB JSON>, mode: "create" | "replace", originalKey? }`. */
export const PUT = route(async (request, { params }: Context) => {
  const table = tableParam((await params).table);
  const target = targetOf(request);
  const { item, mode, originalKey } = await readJson<{ item?: unknown; mode?: unknown; originalKey?: unknown }>(request);
  const info = await describeTable(target, table);
  const problem = itemError(item, [info.partitionKey!, ...(info.sortKey ? [info.sortKey] : [])]);
  if (problem) throw new HttpError(400, "InvalidItem", problem);
  const original = originalKey && typeof originalKey === "object" ? (originalKey as Item) : undefined;
  await putItem(target, table, item as Item, mode === "replace" ? "replace" : "create", original);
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
