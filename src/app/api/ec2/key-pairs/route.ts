import { readJson, route, targetOf } from "@/server/http";
import { idsParam, keyNameParam, obj, tagsParam } from "@/server/routes/ec2";
import { createKeyPair, deleteKeyPairs, listKeyPairs } from "@/server/services/ec2";

export const GET = route(async (request) => Response.json({ keyPairs: await listKeyPairs(targetOf(request)) }));

/** Create key pair. Body: `{ name, type, format, tags }`. Returns the private key. */
export const POST = route(async (request) => {
  const v = obj(await readJson(request));
  return Response.json(
    await createKeyPair(targetOf(request), {
      name: keyNameParam(v.name),
      type: v.type === "ed25519" ? "ed25519" : "rsa",
      format: v.format === "ppk" ? "ppk" : "pem",
      tags: tagsParam(v.tags),
    }),
  );
});

/** Delete key pairs. Body: `{ ids }`. */
export const DELETE = route(async (request) => {
  await deleteKeyPairs(targetOf(request), idsParam(obj(await readJson(request)).ids, "key"));
  return new Response(null, { status: 204 });
});
