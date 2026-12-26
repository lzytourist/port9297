import { HttpError, readJson, route, targetOf } from "@/server/http";
import { checkId, idsParam, obj, subnetsParam } from "@/server/routes/vpc";
import { createSubnets, deleteSubnets, listSubnets, listVpcs } from "@/server/services/vpc";

/** `?vpc=` limits the list to one VPC. */
export const GET = route(async (request) => {
  const vpc = new URL(request.url).searchParams.get("vpc");
  return Response.json({ subnets: await listSubnets(targetOf(request), vpc ? checkId(vpc, "vpc") : undefined) });
});

/** Create subnet. Body: `{ vpcId, subnets: [{ name, az, cidr, tags }] }`. */
export const POST = route(async (request) => {
  const t = targetOf(request);
  const v = obj(await readJson(request));
  const vpcId = checkId(v.vpcId, "vpc");
  const vpc = (await listVpcs(t)).find((x) => x.id === vpcId);
  if (!vpc) throw new HttpError(404, "InvalidVpcID.NotFound", `The vpc ID '${vpcId}' does not exist`);
  const taken = (await listSubnets(t, vpcId)).map((s) => s.cidr);
  return Response.json(await createSubnets(t, vpcId, subnetsParam(v.subnets, vpc.cidrs, taken)));
});

/** Delete subnets. Body: `{ ids }`. Returns the ones that couldn't be deleted. */
export const DELETE = route(async (request) => Response.json(await deleteSubnets(targetOf(request), idsParam(obj(await readJson(request)).ids, "subnet"))));
