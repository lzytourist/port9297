import { readJson, route, targetOf } from "@/server/http";
import { directionParam, groupIdParam, obj, rulesParam } from "@/server/routes/ec2";
import { getSecurityGroup, saveRules } from "@/server/services/ec2";

export const GET = route(async (request) => Response.json(await getSecurityGroup(targetOf(request), groupIdParam(request))));

/** Edit inbound rules / Edit outbound rules. Body: `{ direction, rules }`: the full list after editing. */
export const PUT = route(async (request) => {
  const v = obj(await readJson(request));
  const direction = directionParam(v.direction);
  await saveRules(targetOf(request), groupIdParam(request), direction, rulesParam(v.rules, direction));
  return new Response(null, { status: 204 });
});
