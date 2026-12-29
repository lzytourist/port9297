import { route, targetOf } from "@/server/http";
import { listAliasTargets, listHealthChecks, listHostedZones } from "@/server/services/route53";

export const GET = route(async (request) => {
  const t = targetOf(request);
  const [zones, healthChecks, aliasTargets] = await Promise.all([
    listHostedZones(t).catch(() => []),
    listHealthChecks(t).catch(() => []),
    listAliasTargets(t).catch(() => []),
  ]);
  return Response.json({ zones, healthChecks, aliasTargets });
});
