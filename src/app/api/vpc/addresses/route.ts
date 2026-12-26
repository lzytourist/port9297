import { readJson, route, targetOf } from "@/server/http";
import { idsParam, obj, tagsParam } from "@/server/routes/vpc";
import { allocateAddress, listAddresses, releaseAddresses } from "@/server/services/vpc";

export const GET = route(async (request) => Response.json({ addresses: await listAddresses(targetOf(request)) }));

/** Allocate Elastic IP address. Body: `{ tags }`. */
export const POST = route(async (request) => Response.json(await allocateAddress(targetOf(request), tagsParam(obj(await readJson(request)).tags))));

/** Release Elastic IP addresses. Body: `{ ids }` (allocation IDs). */
export const DELETE = route(async (request) => {
  await releaseAddresses(targetOf(request), idsParam(obj(await readJson(request)).ids, "eipalloc"));
  return new Response(null, { status: 204 });
});
