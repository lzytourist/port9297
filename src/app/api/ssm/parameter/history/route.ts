import { route, targetOf } from "@/server/http";
import { nameParam } from "@/server/routes/ssm";
import { versions } from "@/server/services/ssm";

/** `?name=`, and `&decrypt=1` to show SecureString values. */
export const GET = route(async (request) => {
  const decrypt = new URL(request.url).searchParams.get("decrypt") === "1";
  return Response.json({ versions: await versions(targetOf(request), nameParam(request), decrypt) });
});
