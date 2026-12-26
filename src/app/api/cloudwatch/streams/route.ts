import { HttpError, readJson, route, targetOf } from "@/server/http";
import { namesParam, obj, streamParam } from "@/server/routes/cloudwatch";
import { listMetricStreams, putMetricStream, setStreamsState } from "@/server/services/cloudwatch";

export const GET = route(async (request) => Response.json({ streams: await listMetricStreams(targetOf(request)) }));

/** Create or edit a metric stream. Body: `{ form, update? }`. */
export const POST = route(async (request) => {
  const b = obj(await readJson(request));
  const t = targetOf(request);
  const f = streamParam(b.form);
  if (!b.update && (await listMetricStreams(t)).some((s) => s.name === f.name)) throw new HttpError(400, "ResourceAlreadyExists", `A metric stream named ${f.name} already exists.`);
  await putMetricStream(t, f);
  return Response.json({ name: f.name });
});

/** Start, stop or delete streams. Body: `{ names, action }`. */
export const PUT = route(async (request) => {
  const b = obj(await readJson(request));
  if (!["start", "stop", "delete"].includes(b.action as string)) throw new HttpError(400, "ValidationError", "Choose an action.");
  await setStreamsState(targetOf(request), namesParam(b.names), b.action as "start");
  return new Response(null, { status: 204 });
});
