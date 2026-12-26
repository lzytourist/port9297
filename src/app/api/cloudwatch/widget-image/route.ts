import { readJson, route, targetOf } from "@/server/http";
import { graphProperties } from "@/lib/cloudwatch";
import { graphParam, obj } from "@/server/routes/cloudwatch";
import { widgetImage } from "@/server/services/cloudwatch";

/** Body: `{ graph, start, end }`. Returns the graph as a base64 PNG (GetMetricWidgetImage). */
export const POST = route(async (request) => {
  const b = obj(await readJson(request));
  const t = targetOf(request);
  const props = graphProperties(graphParam(b.graph), t.region);
  const widget = { ...props, width: 900, height: 400, ...(typeof b.start === "string" ? { start: b.start } : {}), ...(typeof b.end === "string" ? { end: b.end } : {}) };
  return Response.json({ png: await widgetImage(t, widget) });
});
