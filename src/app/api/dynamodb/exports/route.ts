import { readJson, route, targetOf } from "@/server/http";
import { exportParam } from "@/server/routes/dynamodb";
import { exportTable, listExports } from "@/server/services/dynamodb-extras";

export const GET = route(async (request) => Response.json({ exports: await listExports(targetOf(request)) }));

/** Starts an export to S3. Body: `{ table, destination: "s3://bucket/prefix", type, exportTime?, from?, to?, viewType?, format }`. */
export const POST = route(async (request) => {
  return Response.json(await exportTable(targetOf(request), exportParam(await readJson(request))), { status: 201 });
});
