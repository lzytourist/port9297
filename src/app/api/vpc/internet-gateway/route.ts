import { HttpError, readJson, route, targetOf } from "@/server/http";
import { checkId, idParam, obj } from "@/server/routes/vpc";
import { attachInternetGateway, deleteInternetGateway, detachInternetGateway } from "@/server/services/vpc";

/** Attach to VPC `{ vpcId }`, or Detach from VPC `{ vpcId: null }`. */
export const PUT = route(async (request) => {
  const v = obj(await readJson(request));
  const t = targetOf(request);
  const id = idParam(request, "igw");
  if (v.vpcId === null) await detachInternetGateway(t, id);
  else if (typeof v.vpcId === "string") await attachInternetGateway(t, id, checkId(v.vpcId, "vpc"));
  else throw new HttpError(400, "ValidationException", "Choose a VPC.");
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  await deleteInternetGateway(targetOf(request), idParam(request, "igw"));
  return new Response(null, { status: 204 });
});
