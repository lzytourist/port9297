import { readJson, route, targetOf } from "@/server/http";
import { createLoadBalancerParam } from "@/server/routes/elb-asg";
import { createLoadBalancer, listLoadBalancers } from "@/server/services/elb";

export const GET = route(async (request) => Response.json({ loadBalancers: await listLoadBalancers(targetOf(request)) }));

export const POST = route(async (request) => {
  const body = await readJson<unknown>(request);
  return Response.json(await createLoadBalancer(targetOf(request), createLoadBalancerParam(body)), { status: 201 });
});
