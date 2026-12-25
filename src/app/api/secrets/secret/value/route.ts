import { readJson, route, targetOf } from "@/server/http";
import { nameParam, obj, valueParam } from "@/server/routes/secrets";
import { getSecretValue, putSecretValue } from "@/server/services/secrets";
import { valueString } from "@/lib/secrets";

/** `?name=` and optionally `&version=`: Retrieve secret value. */
export const GET = route(async (request) => {
  const version = new URL(request.url).searchParams.get("version") ?? undefined;
  return Response.json(await getSecretValue(targetOf(request), nameParam(request), version));
});

/** Body: `{ value }` (key/value pairs or plaintext): stores a new AWSCURRENT version. */
export const PUT = route(async (request) => {
  const v = valueParam(obj(await readJson(request)).value);
  return Response.json(await putSecretValue(targetOf(request), nameParam(request), valueString(v)));
});
