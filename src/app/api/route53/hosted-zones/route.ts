import { readJson, route, targetOf } from "@/server/http";
import { createHostedZoneParam } from "@/server/routes/route53";
import { createHostedZone, listHostedZones } from "@/server/services/route53";

export const GET = route(async (request) => Response.json({ zones: await listHostedZones(targetOf(request)) }));

export const POST = route(async (request) => {
  const body = await readJson<unknown>(request);
  return Response.json(await createHostedZone(targetOf(request), createHostedZoneParam(body)), { status: 201 });
});
