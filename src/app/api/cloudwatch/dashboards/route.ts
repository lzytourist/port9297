import { HttpError, readJson, route, targetOf } from "@/server/http";
import { dashboardParam, namesParam, obj } from "@/server/routes/cloudwatch";
import { deleteDashboards, listDashboards, putDashboard } from "@/server/services/cloudwatch";

export const GET = route(async (request) => Response.json({ dashboards: await listDashboards(targetOf(request)) }));

/** Create or save a dashboard. Body: `{ name, body, create? }`; `create` refuses an existing name. */
export const POST = route(async (request) => {
  const raw = obj(await readJson(request));
  const t = targetOf(request);
  const { name, body } = dashboardParam(raw);
  if (raw.create && (await listDashboards(t)).some((d) => d.name === name)) throw new HttpError(400, "ResourceAlreadyExists", `A dashboard named ${name} already exists. Choose another name.`);
  return Response.json({ name, messages: await putDashboard(t, name, body) });
});

export const DELETE = route(async (request) => {
  await deleteDashboards(targetOf(request), namesParam(obj(await readJson(request)).names));
  return new Response(null, { status: 204 });
});
