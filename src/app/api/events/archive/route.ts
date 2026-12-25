import { readJson, route, targetOf } from "@/server/http";
import { archiveParam, obj, queryParam } from "@/server/routes/events";
import { deleteArchive, getArchive, updateArchive } from "@/server/services/events";

export const GET = route(async (request) => Response.json(await getArchive(targetOf(request), queryParam(request, "name", "an archive"))));

export const PUT = route(async (request) => {
  const name = queryParam(request, "name", "an archive");
  await updateArchive(targetOf(request), archiveParam({ ...obj(obj(await readJson(request)).form), name }, false));
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  await deleteArchive(targetOf(request), queryParam(request, "name", "an archive"));
  return new Response(null, { status: 204 });
});
