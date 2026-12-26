import { readJson, route, targetOf } from "@/server/http";
import { checkId, nameParam, obj, tagsParam } from "@/server/routes/vpc";
import { createRouteTable, listRouteTables } from "@/server/services/vpc";

export const GET = route(async (request) => {
  const vpc = new URL(request.url).searchParams.get("vpc");
  return Response.json({ routeTables: await listRouteTables(targetOf(request), vpc ? checkId(vpc, "vpc") : undefined) });
});

/** Create route table. Body: `{ name, vpcId, tags }`. */
export const POST = route(async (request) => {
  const v = obj(await readJson(request));
  return Response.json(await createRouteTable(targetOf(request), checkId(v.vpcId, "vpc"), nameParam(v.name), tagsParam(v.tags)));
});
