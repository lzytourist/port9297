import { readJson, route, targetOf } from "@/server/http";
import { detectorParam, logGroupParam, obj } from "@/server/routes/logs";
import { createAnomalyDetector, deleteAnomalyDetector, listAnomalies, updateAnomalyDetector } from "@/server/services/logs";

const arnParam = (v: unknown) => (typeof v === "string" && v.startsWith("arn:aws:logs:") ? v : "");

/** `?arn=`: the detector's anomalies. */
export const GET = route(async (request) =>
  Response.json({ anomalies: await listAnomalies(targetOf(request), arnParam(new URL(request.url).searchParams.get("arn"))) }),
);

/** Body: `{ group, detector }`. */
export const POST = route(async (request) => {
  const body = obj(await readJson(request));
  await createAnomalyDetector(targetOf(request), logGroupParam(body.group), detectorParam(body.detector));
  return new Response(null, { status: 201 });
});

/** Body: `{ arn, detector, enabled }`. */
export const PUT = route(async (request) => {
  const body = obj(await readJson(request));
  await updateAnomalyDetector(targetOf(request), arnParam(body.arn), { ...detectorParam(body.detector), enabled: body.enabled !== false });
  return new Response(null, { status: 204 });
});

/** `?arn=`. */
export const DELETE = route(async (request) => {
  await deleteAnomalyDetector(targetOf(request), arnParam(new URL(request.url).searchParams.get("arn")));
  return new Response(null, { status: 204 });
});
