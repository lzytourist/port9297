import { readJson, route, targetOf } from "@/server/http";
import { archiveParam, obj } from "@/server/routes/events";
import { createArchive, listArchives } from "@/server/services/events";

/** `?source=` an event bus ARN, to list only its archives. */
export const GET = route(async (request) => {
  const source = new URL(request.url).searchParams.get("source") || undefined;
  return Response.json({ archives: await listArchives(targetOf(request), source) });
});

export const POST = route(async (request) => {
  await createArchive(targetOf(request), archiveParam(obj(await readJson(request)).form, true));
  return new Response(null, { status: 201 });
});
