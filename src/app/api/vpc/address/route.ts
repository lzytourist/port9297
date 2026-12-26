import { HttpError, readJson, route, targetOf } from "@/server/http";
import { checkId, idParam, obj } from "@/server/routes/vpc";
import { associateAddress, disassociateAddress } from "@/server/services/vpc";

/** Associate Elastic IP address. Body: `{ instanceId }` or `{ networkInterfaceId }`, `privateIp`, `allowReassociation`. */
export const PUT = route(async (request) => {
  const v = obj(await readJson(request));
  const instanceId = v.instanceId ? checkId(v.instanceId, "i") : undefined;
  const networkInterfaceId = v.networkInterfaceId ? checkId(v.networkInterfaceId, "eni") : undefined;
  if (!instanceId && !networkInterfaceId) throw new HttpError(400, "ValidationException", "Choose an instance or a network interface.");
  const privateIp = typeof v.privateIp === "string" ? v.privateIp : "";
  if (privateIp && !/^(\d{1,3}\.){3}\d{1,3}$/.test(privateIp)) throw new HttpError(400, "ValidationException", "Choose a private IP address.");
  return Response.json(await associateAddress(targetOf(request), idParam(request, "eipalloc"), { instanceId, networkInterfaceId, privateIp, allowReassociation: v.allowReassociation === true }));
});

/** Disassociate Elastic IP address. */
export const DELETE = route(async (request) => {
  await disassociateAddress(targetOf(request), idParam(request, "eipalloc"));
  return new Response(null, { status: 204 });
});
