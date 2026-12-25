import { readJson, route, targetOf } from "@/server/http";
import { importParam, keyIdParam, obj, wrappingParams } from "@/server/routes/kms";
import { deleteMaterial, importMaterial, importParameters } from "@/server/services/kms";

/** `?id=&spec=&algorithm=`: the wrapping public key and import token (base64). */
export const GET = route(async (request) => {
  const { spec, algorithm } = wrappingParams(request);
  return Response.json(await importParameters(targetOf(request), keyIdParam(request), spec, algorithm));
});

/** Body: `{ form }`: the wrapped key material and import token (base64) and the expiration option. */
export const POST = route(async (request) => {
  await importMaterial(targetOf(request), keyIdParam(request), importParam(obj(await readJson(request)).form));
  return new Response(null, { status: 204 });
});

/** Delete key material: the key waits for new material (Pending import). */
export const DELETE = route(async (request) => {
  await deleteMaterial(targetOf(request), keyIdParam(request));
  return new Response(null, { status: 204 });
});
