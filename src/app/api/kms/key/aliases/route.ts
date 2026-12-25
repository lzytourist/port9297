import { readJson, route, targetOf } from "@/server/http";
import { aliasParam, keyIdParam, obj } from "@/server/routes/kms";
import { createAlias, deleteAlias } from "@/server/services/kms";

/** Body: `{ alias }`: Create alias for the key. */
export const POST = route(async (request) => {
  await createAlias(targetOf(request), keyIdParam(request), aliasParam(obj(await readJson(request)).alias));
  return new Response(null, { status: 201 });
});

/** `?alias=`: Delete the alias (the key stays). */
export const DELETE = route(async (request) => {
  await deleteAlias(targetOf(request), aliasParam(new URL(request.url).searchParams.get("alias") ?? ""));
  return new Response(null, { status: 204 });
});
