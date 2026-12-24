import { readJson, route, targetOf } from "@/server/http";
import { createTableParam } from "@/server/routes/dynamodb";
import { createTable, listTables } from "@/server/services/dynamodb";

export const GET = route(async (request) => {
  return Response.json({ tables: await listTables(targetOf(request)) });
});

/** Creates a table. Body: see CreateTableInput (name, keys, class, capacity, indexes, encryption, protection, tags). */
export const POST = route(async (request) => {
  const input = createTableParam(await readJson(request));
  await createTable(targetOf(request), input);
  return Response.json({ name: input.name }, { status: 201 });
});
