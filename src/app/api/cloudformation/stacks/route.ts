import { readJson, route, targetOf } from "@/server/http";
import { createStackParam, filterQuery } from "@/server/routes/cloudformation";
import { createStack, listStacks } from "@/server/services/cloudformation";

export const GET = route(async (request) => Response.json({ stacks: await listStacks(targetOf(request), filterQuery(request)) }));

export const POST = route(async (request) => {
  const body = await readJson<unknown>(request);
  return Response.json(await createStack(targetOf(request), createStackParam(body)), { status: 201 });
});
