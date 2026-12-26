import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj, rangeParam, rowsParam } from "@/server/routes/cloudwatch";
import { metricData } from "@/server/services/cloudwatch";

/** Body: `{ rows, range: { start, end }, period }`. GetMetricData for a graph. */
export const POST = route(async (request) => {
  const b = obj(await readJson(request));
  const period = typeof b.period === "number" && b.period >= 1 ? b.period : 300;
  const { start, end } = rangeParam(b.range);
  if ((end.getTime() - start.getTime()) / 1000 / period > 100_800) throw new HttpError(400, "ValidationError", "Too many datapoints: choose a longer period or a shorter time range.");
  return Response.json(await metricData(targetOf(request), rowsParam(b.rows), start, end, period));
});
