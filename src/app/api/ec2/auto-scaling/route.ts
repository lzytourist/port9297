import { readJson, route, targetOf } from "@/server/http";
import { createAsgParam } from "@/server/routes/elb-asg";
import { createAutoScalingGroup, listAutoScalingGroups } from "@/server/services/autoscaling";

export const GET = route(async (request) => Response.json({ groups: await listAutoScalingGroups(targetOf(request)) }));

export const POST = route(async (request) => {
  const body = await readJson<unknown>(request);
  return Response.json(await createAutoScalingGroup(targetOf(request), createAsgParam(body)), { status: 201 });
});
