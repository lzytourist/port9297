import { HttpError, readJson, route, targetOf } from "@/server/http";
import { checkId, idParam, nameParam, obj, tagsParam } from "@/server/routes/vpc";
import { createNatGateway, deleteNatGateway, listNatGateways } from "@/server/services/vpc";

export const GET = route(async (request) => Response.json({ natGateways: await listNatGateways(targetOf(request)) }));

/** Create NAT gateway. Body: `{ name, subnetId, connectivity, allocationId, tags }`. */
export const POST = route(async (request) => {
  const v = obj(await readJson(request));
  const connectivity = v.connectivity === "private" ? "private" : "public";
  if (connectivity === "public" && !v.allocationId) throw new HttpError(400, "ValidationException", "Choose an Elastic IP allocation ID, or allocate one.");
  return Response.json(
    await createNatGateway(targetOf(request), {
      name: nameParam(v.name),
      subnetId: checkId(v.subnetId, "subnet"),
      connectivity,
      allocationId: connectivity === "public" ? checkId(v.allocationId, "eipalloc") : "",
      tags: tagsParam(v.tags),
    }),
  );
});

/** `?id=`: Delete NAT gateway. */
export const DELETE = route(async (request) => {
  await deleteNatGateway(targetOf(request), idParam(request, "nat"));
  return new Response(null, { status: 204 });
});
