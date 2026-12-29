import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj, queryParam, tagsParam } from "@/server/routes/route53";
import { deleteHostedZone, getHostedZone, updateHostedZone } from "@/server/services/route53";

export const GET = route(async (request) =>
  Response.json(await getHostedZone(targetOf(request), queryParam(request, "id", "hosted zone ID"))),
);

export const PATCH = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const id = (typeof body.id === "string" && body.id.trim()) || queryParam(request, "id", "hosted zone ID");

  if (body.kind === "comment") {
    await updateHostedZone(t, { id, kind: "comment", comment: typeof body.comment === "string" ? body.comment : "" });
    return new Response(null, { status: 204 });
  }
  if (body.kind === "associate-vpc" || body.kind === "disassociate-vpc") {
    const vpcId = typeof body.vpcId === "string" ? body.vpcId.trim() : "";
    const vpcRegion = typeof body.vpcRegion === "string" && body.vpcRegion.trim() ? body.vpcRegion.trim() : t.region;
    if (!vpcId) throw new HttpError(400, "ValidationException", "Select a VPC.");
    await updateHostedZone(t, { id, kind: body.kind, vpcId, vpcRegion });
    return new Response(null, { status: 204 });
  }
  if (body.kind === "tags") {
    await updateHostedZone(t, { id, kind: "tags", tags: tagsParam(body.tags) });
    return new Response(null, { status: 204 });
  }
  throw new HttpError(400, "ValidationException", "Unsupported hosted zone update kind.");
});

export const DELETE = route(async (request) => {
  const id = queryParam(request, "id", "hosted zone ID");
  const force = new URL(request.url).searchParams.get("force") !== "false";
  await deleteHostedZone(targetOf(request), { id, force });
  return new Response(null, { status: 204 });
});
