import { route, targetOf } from "@/server/http";
import { nameParam } from "@/server/routes/cloudwatch";
import { alarmHistory } from "@/server/services/cloudwatch";

/** `?name=&type=` (ConfigurationUpdate, StateUpdate, Action, AlarmContributorStateUpdate...). */
export const GET = route(async (request) => {
  const type = new URL(request.url).searchParams.get("type") || undefined;
  return Response.json({ items: await alarmHistory(targetOf(request), nameParam(request), type) });
});
