import { readJson, route, targetOf } from "@/server/http";
import { idParam, obj } from "@/server/routes/vpc";
import { deleteVpc, getVpc, setVpcDns } from "@/server/services/vpc";

export const GET = route(async (request) => Response.json(await getVpc(targetOf(request), idParam(request, "vpc"))));

/** Edit VPC settings. Body: `{ dnsSupport, dnsHostnames }`. */
export const PATCH = route(async (request) => {
  const v = obj(await readJson(request));
  await setVpcDns(targetOf(request), idParam(request, "vpc"), v.dnsSupport !== false, v.dnsHostnames === true);
  return new Response(null, { status: 204 });
});

/** Delete VPC, with the resources the console deletes with it. */
export const DELETE = route(async (request) => {
  await deleteVpc(targetOf(request), idParam(request, "vpc"));
  return new Response(null, { status: 204 });
});
