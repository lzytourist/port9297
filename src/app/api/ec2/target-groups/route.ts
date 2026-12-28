import { readJson, route, targetOf } from "@/server/http";
import { createTargetGroupParam } from "@/server/routes/elb-asg";
import { createTargetGroup, listTargetGroups } from "@/server/services/elb";

export const GET = route(async (request) => Response.json({ targetGroups: await listTargetGroups(targetOf(request)) }));

export const POST = route(async (request) => {
  const body = await readJson<unknown>(request);
  return Response.json(await createTargetGroup(targetOf(request), createTargetGroupParam(body)), { status: 201 });
});
