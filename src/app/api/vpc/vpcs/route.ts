import { readJson, route, targetOf } from "@/server/http";
import { obj, vpcFormParam } from "@/server/routes/vpc";
import { availabilityZones, createVpc, listVpcs } from "@/server/services/vpc";

export const GET = route(async (request) => Response.json({ vpcs: await listVpcs(targetOf(request)) }));

/** Create VPC. Body: `{ form }`. Returns the VPC ID and the steps done. */
export const POST = route(async (request) => {
  const t = targetOf(request);
  const azs = (await availabilityZones(t)).map((z) => z.name);
  return Response.json(await createVpc(t, vpcFormParam(obj(await readJson(request)).form, azs)));
});
