import { readJson, route, targetOf } from "@/server/http";
import { createLaunchTemplateParam } from "@/server/routes/elb-asg";
import { createLaunchTemplate, listLaunchTemplates } from "@/server/services/autoscaling";

export const GET = route(async (request) => Response.json({ launchTemplates: await listLaunchTemplates(targetOf(request)) }));

export const POST = route(async (request) => {
  const body = await readJson<unknown>(request);
  return Response.json(await createLaunchTemplate(targetOf(request), createLaunchTemplateParam(body)), { status: 201 });
});
