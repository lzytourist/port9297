import { readJson, route, targetOf } from "@/server/http";
import { obj } from "@/server/routes/cloudwatch";
import { deleteAnomalyModel, listAnomalyModels, putAnomalyModel } from "@/server/services/cloudwatch";

const str = (v: unknown) => (typeof v === "string" ? v : "");
function model(v: unknown) {
  const m = obj(v);
  return {
    namespace: str(m.namespace),
    metricName: str(m.metricName),
    dimensions: (Array.isArray(m.dimensions) ? m.dimensions : []).map((d) => ({ name: str(obj(d).name), value: str(obj(d).value) })),
    stat: str(m.stat) || "Average",
    excluded: (Array.isArray(m.excluded) ? m.excluded : []).map((x) => ({ start: str(obj(x).start), end: str(obj(x).end) })).filter((x) => x.start && x.end),
    timezone: str(m.timezone) || undefined,
  };
}

export const GET = route(async (request) => Response.json({ models: await listAnomalyModels(targetOf(request)) }));

/** Edit anomaly detection model. Body: `{ model }`. */
export const PUT = route(async (request) => {
  await putAnomalyModel(targetOf(request), model(obj(await readJson(request)).model));
  return new Response(null, { status: 204 });
});

/** Delete anomaly detection model. Body: `{ model }`. */
export const DELETE = route(async (request) => {
  await deleteAnomalyModel(targetOf(request), model(obj(await readJson(request)).model));
  return new Response(null, { status: 204 });
});
