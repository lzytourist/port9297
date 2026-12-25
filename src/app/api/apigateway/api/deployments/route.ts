import { HttpError, readJson, route, targetOf } from "@/server/http";
import { apiIdParam, obj } from "@/server/routes/apigw";
import { deploy, listDeployments } from "@/server/services/apigw";

export const GET = route(async (request) => Response.json({ deployments: await listDeployments(targetOf(request), apiIdParam(request)) }));

/** Body: `{ stage, description }`: Deploy to a stage. */
export const POST = route(async (request) => {
  const v = obj(await readJson(request));
  const stage = typeof v.stage === "string" ? v.stage : "";
  const description = typeof v.description === "string" ? v.description : "";
  if (!stage) throw new HttpError(400, "BadRequestException", "Choose a stage.");
  if (description.length > 1024) throw new HttpError(400, "BadRequestException", "A description can have up to 1,024 characters.");
  return Response.json(await deploy(targetOf(request), apiIdParam(request), stage, description), { status: 201 });
});
