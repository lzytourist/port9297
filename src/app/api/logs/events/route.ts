import { route, targetOf } from "@/server/http";
import { getLogEvents, logGroupParam, logStreamParam } from "@/server/services/logs";

/** `?group=&stream=&token=`: one page of a stream's events. */
export const GET = route(async (request) => {
  const params = new URL(request.url).searchParams;
  return Response.json(
    await getLogEvents(
      targetOf(request),
      logGroupParam(params.get("group")),
      logStreamParam(params.get("stream")),
      params.get("token") || undefined,
    ),
  );
});
