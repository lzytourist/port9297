import { HttpError, readJson, route, targetOf } from "@/server/http";
import { nameParam, obj, replicasParam } from "@/server/routes/secrets";
import { addReplicas, removeReplica } from "@/server/services/secrets";

/** Body: `{ replicas: [{ region, kmsKeyId }] }`. */
export const POST = route(async (request) => {
  const t = targetOf(request);
  await addReplicas(t, nameParam(request), replicasParam(obj(await readJson(request)).replicas, t.region));
  return new Response(null, { status: 204 });
});

/** `?name=&region=`: Delete replica. */
export const DELETE = route(async (request) => {
  const region = new URL(request.url).searchParams.get("region") ?? "";
  if (!/^[a-z]{2}(-[a-z]+)+-\d{1,2}$/.test(region)) throw new HttpError(400, "InvalidParameterException", "Choose a replica.");
  await removeReplica(targetOf(request), nameParam(request), region);
  return new Response(null, { status: 204 });
});
