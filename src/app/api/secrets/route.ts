import { readJson, route, targetOf } from "@/server/http";
import { createParam, obj } from "@/server/routes/secrets";
import { createSecret, listSecrets } from "@/server/services/secrets";
import { secretStringOf } from "@/lib/secrets";

/** Secrets in the Region; `?deleted=1` also lists those scheduled for deletion. */
export const GET = route(async (request) => {
  const deleted = new URL(request.url).searchParams.get("deleted") === "1";
  return Response.json({ secrets: await listSecrets(targetOf(request), deleted) });
});

/** Body: `{ form }` (the Store a new secret wizard). */
export const POST = route(async (request) => {
  const t = targetOf(request);
  const f = createParam(obj(await readJson(request)).form, t.region);
  return Response.json(await createSecret(t, f, secretStringOf(f)), { status: 201 });
});
