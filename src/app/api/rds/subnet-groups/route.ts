import { readJson, route, targetOf } from "@/server/http";
import { HttpError } from "@/server/http";
import { subnetGroupParam } from "@/server/routes/rds";
import { deleteSubnetGroup, listSubnetGroups, saveSubnetGroup } from "@/server/services/rds-extras";

export const GET = route(async (request) => Response.json({ subnetGroups: await listSubnetGroups(targetOf(request)) }));

export const POST = route(async (request) => {
  const body = await readJson<unknown>(request);
  await saveSubnetGroup(targetOf(request), subnetGroupParam(body, "create"));
  return new Response(null, { status: 201 });
});

export const PUT = route(async (request) => {
  const body = await readJson<unknown>(request);
  await saveSubnetGroup(targetOf(request), subnetGroupParam(body, "edit"));
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  const name = new URL(request.url).searchParams.get("name")?.trim() ?? "";
  if (!name || name === "default") throw new HttpError(400, "ValidationException", "Specify a custom DB subnet group to delete.");
  await deleteSubnetGroup(targetOf(request), name);
  return new Response(null, { status: 204 });
});
