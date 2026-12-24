import { HttpError, readJson, route, targetOf } from "@/server/http";
import { lifecycleRuleParam } from "@/server/routes/s3";
import { bucketParam } from "@/server/services/params";
import { getLifecycleRules, setLifecycleRules } from "@/server/services/s3";

type Context = RouteContext<"/api/s3/buckets/[bucket]/lifecycle">;

export const GET = route(async (request, { params }: Context) =>
  Response.json({ rules: await getLifecycleRules(targetOf(request), bucketParam((await params).bucket)) }),
);

/** Replaces all rules. Body: `{ rules }`. */
export const PUT = route(async (request, { params }: Context) => {
  const { rules } = await readJson<{ rules?: unknown }>(request);
  if (!Array.isArray(rules) || rules.length > 1000) throw new HttpError(400, "InvalidRules", "Send the list of rules.");
  const parsed = rules.map(lifecycleRuleParam);
  if (new Set(parsed.map((r) => r.id)).size !== parsed.length) throw new HttpError(400, "DuplicateRule", "Each rule needs a unique name.");
  await setLifecycleRules(targetOf(request), bucketParam((await params).bucket), parsed);
  return new Response(null, { status: 204 });
});
