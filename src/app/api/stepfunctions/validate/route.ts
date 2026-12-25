import { readJson, route, targetOf } from "@/server/http";
import { definitionParam, obj } from "@/server/routes/sfn";
import { validateDefinition } from "@/server/services/sfn";

/** Body: `{ definition, type }`. The service's checks of the definition. */
export const POST = route(async (request) => {
  const v = obj(await readJson(request));
  return Response.json({ diagnostics: await validateDefinition(targetOf(request), definitionParam(v.definition), v.type === "EXPRESS" ? "EXPRESS" : "STANDARD") });
});
