import { readJson, route, targetOf } from "@/server/http";
import { inspectTemplateParam } from "@/server/routes/cloudformation";
import { inspectTemplate, listWizardOptions } from "@/server/services/cloudformation";

export const GET = route(async (request) => Response.json(await listWizardOptions(targetOf(request))));

export const POST = route(async (request) => {
  const body = await readJson<unknown>(request);
  return Response.json(await inspectTemplate(targetOf(request), inspectTemplateParam(body)));
});
