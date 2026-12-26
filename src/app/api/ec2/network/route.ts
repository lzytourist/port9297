import { route, targetOf } from "@/server/http";
import { listSubnets, listVpcs } from "@/server/services/ec2";

/** VPCs and subnets, for the launch wizard and Create security group. */
export const GET = route(async (request) => {
  const t = targetOf(request);
  const [vpcs, subnets] = await Promise.all([listVpcs(t), listSubnets(t)]);
  return Response.json({ vpcs, subnets });
});
