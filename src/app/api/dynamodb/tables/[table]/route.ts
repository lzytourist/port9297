import { route, targetOf } from "@/server/http";
import { backupNameParam } from "@/server/routes/dynamodb";
import { deleteTable, describeTable, tableParam } from "@/server/services/dynamodb";

type Context = RouteContext<"/api/dynamodb/tables/[table]">;

export const GET = route(async (request, { params }: Context) => {
  return Response.json(await describeTable(targetOf(request), tableParam((await params).table)));
});

/** Deletes a table. `?backup=<name>` makes an on-demand backup first; `?alarms=1` deletes its CloudWatch alarms. */
export const DELETE = route(async (request, { params }: Context) => {
  const url = new URL(request.url);
  const backup = url.searchParams.get("backup");
  await deleteTable(targetOf(request), tableParam((await params).table), {
    backupName: backup ? backupNameParam(backup) : null,
    deleteAlarms: url.searchParams.get("alarms") === "1",
  });
  return new Response(null, { status: 204 });
});
