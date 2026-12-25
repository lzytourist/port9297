import { route, targetOf } from "@/server/http";
import { logGroupParam, logStreamParam, timeParam } from "@/server/routes/logs";
import { filterLogEvents, getLogEvents } from "@/server/services/logs";

/**
 * Events of one stream (`?group=&stream=`), or matching events across the group's streams
 * when `pattern` or `streams` is given (or no stream). Also: `start`, `end` (epoch ms),
 * `token`, `unmask=1`.
 */
export const GET = route(async (request) => {
  const p = new URL(request.url).searchParams;
  const t = targetOf(request);
  const group = logGroupParam(p.get("group"));
  const q = { startTime: timeParam(p.get("start")), endTime: timeParam(p.get("end")), token: p.get("token") || undefined, unmask: p.get("unmask") === "1" };
  const stream = p.get("stream");
  if (stream && !p.get("pattern")) return Response.json(await getLogEvents(t, group, logStreamParam(stream), q));
  const streams = [...(stream ? [stream] : []), ...p.getAll("streams")].map(logStreamParam);
  return Response.json(await filterLogEvents(t, group, { ...q, pattern: (p.get("pattern") ?? "").slice(0, 1024), streams }));
});
