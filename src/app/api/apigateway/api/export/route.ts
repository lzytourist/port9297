import { route, targetOf } from "@/server/http";
import { apiIdParam } from "@/server/routes/apigw";
import { exportApi } from "@/server/services/apigw";

/** `?format=JSON|YAML&stage=&extensions=1`: the OpenAPI 3.0 definition, as a file. */
export const GET = route(async (request) => {
  const q = new URL(request.url).searchParams;
  const id = apiIdParam(request);
  const format = q.get("format") === "YAML" ? "YAML" : "JSON";
  const text = await exportApi(targetOf(request), id, { format, stage: q.get("stage") ?? undefined, extensions: q.get("extensions") === "1" });
  return new Response(text, {
    headers: {
      "content-type": format === "JSON" ? "application/json" : "application/yaml",
      "content-disposition": `attachment; filename="${id}-oas30.${format === "JSON" ? "json" : "yaml"}"`,
    },
  });
});
