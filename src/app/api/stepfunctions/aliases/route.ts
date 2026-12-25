import { readJson, route, targetOf } from "@/server/http";
import { aliasParam, arnParam, obj } from "@/server/routes/sfn";
import { createAlias, deleteAlias, listAliases, updateAlias } from "@/server/services/sfn";

/** `?arn=` of the state machine. */
export const GET = route(async (request) => Response.json({ aliases: await listAliases(targetOf(request), arnParam(request)) }));

/** Body: `{ form }`. */
export const POST = route(async (request) => Response.json({ arn: await createAlias(targetOf(request), aliasParam(obj(await readJson(request)).form, false)) }, { status: 201 }));

/** `?arn=` of the alias. Body: `{ form }`. */
export const PATCH = route(async (request) => {
  await updateAlias(targetOf(request), arnParam(request, "arn", "an alias"), aliasParam(obj(await readJson(request)).form, true));
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  await deleteAlias(targetOf(request), arnParam(request, "arn", "an alias"));
  return new Response(null, { status: 204 });
});
