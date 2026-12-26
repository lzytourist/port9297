import { HttpError, readJson, route, targetOf } from "@/server/http";
import { checkId, idParam, obj } from "@/server/routes/vpc";
import { setSubnetPublicIp, setSubnetRouteTable } from "@/server/services/vpc";

/** Edit subnet settings `{ mapPublicIp }`, or Edit route table association `{ routeTableId }`. */
export const PATCH = route(async (request) => {
  const v = obj(await readJson(request));
  const t = targetOf(request);
  const id = idParam(request, "subnet");
  if (typeof v.mapPublicIp === "boolean") await setSubnetPublicIp(t, id, v.mapPublicIp);
  else if ("routeTableId" in v) await setSubnetRouteTable(t, id, checkId(v.routeTableId, "rtb"));
  else throw new HttpError(400, "ValidationException", "Nothing to change.");
  return new Response(null, { status: 204 });
});
