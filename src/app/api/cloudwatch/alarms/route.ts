import { HttpError, readJson, route, targetOf } from "@/server/http";
import { compositeAlarmParam, logAlarmParam, metricAlarmParam, namesParam, obj } from "@/server/routes/cloudwatch";
import { deleteAlarms, listAlarms, putCompositeAlarm, putLogAlarm, putMetricAlarm, setAlarmActions } from "@/server/services/cloudwatch";

export const GET = route(async (request) => Response.json({ alarms: await listAlarms(targetOf(request)) }));

/** Create or update an alarm. Body: `{ type: "metric" | "composite" | "log", form, update? }`. */
export const POST = route(async (request) => {
  const b = obj(await readJson(request));
  const t = targetOf(request);
  const existing = await listAlarms(t);
  const name = typeof obj(b.form).name === "string" ? (obj(b.form).name as string) : "";
  if (!b.update && existing.some((a) => a.name === name)) throw new HttpError(400, "ResourceAlreadyExists", `An alarm named ${name} already exists. Choose another name.`);
  if (b.type === "composite") await putCompositeAlarm(t, compositeAlarmParam(b.form, existing.map((a) => a.name)));
  else if (b.type === "log") await putLogAlarm(t, logAlarmParam(b.form));
  else await putMetricAlarm(t, metricAlarmParam(b.form));
  return Response.json({ name });
});

/** Alarm actions: Body `{ names, actionsEnabled }`. */
export const PUT = route(async (request) => {
  const b = obj(await readJson(request));
  if (typeof b.actionsEnabled !== "boolean") throw new HttpError(400, "ValidationError", "Choose to enable or disable actions.");
  await setAlarmActions(targetOf(request), namesParam(b.names), b.actionsEnabled);
  return new Response(null, { status: 204 });
});

/** Delete alarms. Body: `{ names }`. */
export const DELETE = route(async (request) => {
  await deleteAlarms(targetOf(request), namesParam(obj(await readJson(request)).names));
  return new Response(null, { status: 204 });
});
