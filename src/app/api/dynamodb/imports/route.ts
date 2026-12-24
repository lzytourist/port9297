import { readJson, route, targetOf } from "@/server/http";
import { importParam } from "@/server/routes/dynamodb";
import { importTable, listImports } from "@/server/services/dynamodb-extras";

export const GET = route(async (request) => Response.json({ imports: await listImports(targetOf(request)) }));

/** Starts an import from S3 into a new table. Body: see ImportInput, with `source: "s3://bucket/prefix"`. */
export const POST = route(async (request) => {
  return Response.json(await importTable(targetOf(request), importParam(await readJson(request))), { status: 201 });
});
