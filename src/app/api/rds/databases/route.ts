import { readJson, route, targetOf } from "@/server/http";
import { addReaderParam, createDatabaseParam, obj } from "@/server/routes/rds";
import { addReaderInstance, createDatabase, listDatabases } from "@/server/services/rds";

export const GET = route(async (request) => Response.json(await listDatabases(targetOf(request))));

export const POST = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  if (body.action === "add-reader") {
    return Response.json(await addReaderInstance(t, addReaderParam(body)), { status: 201 });
  }
  return Response.json(await createDatabase(t, createDatabaseParam(body)), { status: 201 });
});
