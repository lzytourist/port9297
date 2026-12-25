import { HttpError, readJson, route, targetOf } from "@/server/http";
import { buildInsightRule } from "@/lib/logs";
import { insightRuleParam, logGroupParam, obj } from "@/server/routes/logs";
import { insightRuleReport, putInsightRule, setInsightRuleState } from "@/server/services/logs";

/** `?rule=&hours=`: the rule's top contributors. */
export const GET = route(async (request) => {
  const p = new URL(request.url).searchParams;
  const hours = Number(p.get("hours") ?? 1);
  if (![1, 3, 12, 24, 72, 168].includes(hours)) throw new HttpError(400, "InvalidRange", "Choose a supported time range.");
  return Response.json(await insightRuleReport(targetOf(request), p.get("rule") ?? "", hours));
});

/** Body: `{ group, rule }`: creates a rule over the log group. */
export const POST = route(async (request) => {
  const body = obj(await readJson(request));
  const group = logGroupParam(body.group);
  const rule = insightRuleParam(body.rule);
  await putInsightRule(targetOf(request), rule.name, buildInsightRule(rule, [group]));
  return new Response(null, { status: 201 });
});

/** Body: `{ names, action: "enable" | "disable" | "delete" }`. */
export const PUT = route(async (request) => {
  const body = obj(await readJson(request));
  const names = (Array.isArray(body.names) ? body.names : []).filter((n): n is string => typeof n === "string");
  if (!names.length || !["enable", "disable", "delete"].includes(body.action as string)) throw new HttpError(400, "InvalidParameter", "Choose rules and an action.");
  await setInsightRuleState(targetOf(request), names, body.action as "enable" | "disable" | "delete");
  return new Response(null, { status: 204 });
});
