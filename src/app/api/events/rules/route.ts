import { readJson, route, targetOf } from "@/server/http";
import { obj, ruleParam } from "@/server/routes/events";
import { listRules, saveRule } from "@/server/services/events";

/** `?bus=`, the default event bus when left out. */
export const GET = route(async (request) => {
  const bus = new URL(request.url).searchParams.get("bus") || "default";
  return Response.json({ rules: await listRules(targetOf(request), bus) });
});

/** Body: `{ form }` (Create rule). */
export const POST = route(async (request) => {
  const f = ruleParam(obj(await readJson(request)).form, true);
  return Response.json(await saveRule(targetOf(request), f, true), { status: 201 });
});
