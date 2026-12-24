import { SORT_OPERATORS, type Item, type SortOperator } from "@/lib/dynamodb";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { filtersParam } from "@/server/routes/dynamodb";
import { exploreItems, tableParam } from "@/server/services/dynamodb";

/**
 * Scans or queries a table. Body: `{ mode: "scan" | "query", index?, partitionValue?,
 * sortOperator?, sortValue?, sortValue2?, filters?, ascending?, limit?, startKey? }`.
 */
export const POST = route(async (request, { params }: RouteContext<"/api/dynamodb/tables/[table]/items/explore">) => {
  const table = tableParam((await params).table);
  const body = await readJson<Record<string, unknown>>(request);
  const str = (v: unknown) => (typeof v === "string" && v !== "" ? v : undefined);
  const limit = body.limit === undefined ? 50 : Number(body.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
    throw new HttpError(400, "InvalidLimit", "Limit must be from 1 to 1000.");
  }
  const sortOperator = str(body.sortOperator);
  if (sortOperator && !SORT_OPERATORS.some((o) => o.value === sortOperator)) {
    throw new HttpError(400, "InvalidOperator", "Unknown sort key condition.");
  }
  if (body.startKey !== undefined && (typeof body.startKey !== "object" || body.startKey === null)) {
    throw new HttpError(400, "InvalidStartKey", "Invalid start key.");
  }
  return Response.json(
    await exploreItems(targetOf(request), table, {
      mode: body.mode === "query" ? "query" : "scan",
      index: str(body.index),
      partitionValue: str(body.partitionValue),
      sortOperator: sortOperator as SortOperator | undefined,
      sortValue: str(body.sortValue),
      sortValue2: str(body.sortValue2),
      filters: filtersParam(body.filters),
      ascending: body.ascending !== false,
      limit,
      startKey: body.startKey as Item | undefined,
    }),
  );
});
