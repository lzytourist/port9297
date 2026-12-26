import { HttpError, readJson, route, targetOf } from "@/server/http";
import { idParam, idsParam, obj, routesParam } from "@/server/routes/vpc";
import { deleteRouteTable, getRouteTable, saveAssociations, saveRoutes, setMainRouteTable } from "@/server/services/vpc";

export const GET = route(async (request) => Response.json(await getRouteTable(targetOf(request), idParam(request, "rtb"))));

/** Edit routes `{ routes }`, Edit subnet associations `{ subnetIds }`, or Set main route table `{ main: true }`. */
export const PUT = route(async (request) => {
  const v = obj(await readJson(request));
  const t = targetOf(request);
  const id = idParam(request, "rtb");
  if (Array.isArray(v.routes)) await saveRoutes(t, id, routesParam(v.routes));
  else if (Array.isArray(v.subnetIds)) await saveAssociations(t, id, v.subnetIds.length ? idsParam(v.subnetIds, "subnet") : []);
  else if (v.main === true) await setMainRouteTable(t, id);
  else throw new HttpError(400, "ValidationException", "Nothing to change.");
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  await deleteRouteTable(targetOf(request), idParam(request, "rtb"));
  return new Response(null, { status: 204 });
});
