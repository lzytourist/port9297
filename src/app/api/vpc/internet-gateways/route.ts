import { readJson, route, targetOf } from "@/server/http";
import { nameParam, obj, tagsParam } from "@/server/routes/vpc";
import { createInternetGateway, listInternetGateways } from "@/server/services/vpc";

export const GET = route(async (request) => Response.json({ internetGateways: await listInternetGateways(targetOf(request)) }));

/** Create internet gateway. Body: `{ name, tags }`. */
export const POST = route(async (request) => {
  const v = obj(await readJson(request));
  return Response.json(await createInternetGateway(targetOf(request), nameParam(v.name), tagsParam(v.tags)));
});
