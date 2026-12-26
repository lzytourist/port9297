import { readJson, route, targetOf } from "@/server/http";
import { keyNameParam, obj, publicKeyParam, tagsParam } from "@/server/routes/ec2";
import { importKeyPair } from "@/server/services/ec2";

/** Import key pair. Body: `{ name, publicKey, tags }`. */
export const POST = route(async (request) => {
  const v = obj(await readJson(request));
  return Response.json(await importKeyPair(targetOf(request), { name: keyNameParam(v.name), publicKey: publicKeyParam(v.publicKey), tags: tagsParam(v.tags) }));
});
