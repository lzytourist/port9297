import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj } from "@/server/routes/ssm";
import { getSettings, setDefaultTier, setThroughput } from "@/server/services/ssm";
import { DEFAULT_TIERS } from "@/lib/ssm";

export const GET = route(async (request) => Response.json(await getSettings(targetOf(request))));

/** Body: `{ defaultTier }` or `{ highThroughput }`. */
export const PUT = route(async (request) => {
  const t = targetOf(request);
  const v = obj(await readJson(request));
  if ("defaultTier" in v) {
    if (!DEFAULT_TIERS.some((x) => x.value === v.defaultTier)) throw new HttpError(400, "ValidationException", "Choose a default tier.");
    await setDefaultTier(t, v.defaultTier as string);
  } else if (typeof v.highThroughput === "boolean") await setThroughput(t, v.highThroughput);
  else throw new HttpError(400, "ValidationException", "Choose a setting to change.");
  return new Response(null, { status: 204 });
});
