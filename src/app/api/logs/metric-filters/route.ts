import { HttpError, readJson, route, targetOf } from "@/server/http";
import { logGroupParam, metricFilterParam, obj } from "@/server/routes/logs";
import { deleteMetricFilter, putMetricFilter, testMetricFilter } from "@/server/services/logs";

/** Body: `{ group, filter }` creates or replaces a metric filter; `{ test: { pattern, messages } }` runs Test pattern. */
export const POST = route(async (request) => {
  const body = obj(await readJson(request));
  if (body.test) {
    const test = obj(body.test);
    const messages = (Array.isArray(test.messages) ? test.messages : []).filter((m): m is string => typeof m === "string" && m.length > 0).slice(0, 50);
    if (!messages.length) throw new HttpError(400, "InvalidParameterException", "Enter or choose some log events to test.");
    return Response.json({ matches: await testMetricFilter(targetOf(request), typeof test.pattern === "string" ? test.pattern : "", messages) });
  }
  await putMetricFilter(targetOf(request), logGroupParam(body.group), metricFilterParam(body.filter));
  return new Response(null, { status: 201 });
});

/** `?group=&filter=`. */
export const DELETE = route(async (request) => {
  const p = new URL(request.url).searchParams;
  await deleteMetricFilter(targetOf(request), logGroupParam(p.get("group")), p.get("filter") ?? "");
  return new Response(null, { status: 204 });
});
