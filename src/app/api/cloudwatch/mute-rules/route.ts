import { HttpError, readJson, route, targetOf } from "@/server/http";
import { muteRuleParam, namesParam, obj } from "@/server/routes/cloudwatch";
import { deleteMuteRules, listMuteRules, putMuteRule } from "@/server/services/cloudwatch";

export const GET = route(async (request) => Response.json({ rules: await listMuteRules(targetOf(request)) }));

/** Create or edit a mute rule. Body: `{ form, update? }`. */
export const POST = route(async (request) => {
  const b = obj(await readJson(request));
  const t = targetOf(request);
  const f = muteRuleParam(b.form);
  if (!b.update && (await listMuteRules(t)).some((r) => r.name === f.name)) throw new HttpError(400, "ResourceAlreadyExists", `A mute rule named ${f.name} already exists.`);
  await putMuteRule(t, f);
  return Response.json({ name: f.name });
});

export const DELETE = route(async (request) => {
  await deleteMuteRules(targetOf(request), namesParam(obj(await readJson(request)).names));
  return new Response(null, { status: 204 });
});
