import { route, targetOf } from "@/server/http";
import { stackIdQuery } from "@/server/routes/cloudformation";
import { getStackTemplate } from "@/server/services/cloudformation";

export const GET = route(async (request) => {
  const stage = new URL(request.url).searchParams.get("stage") === "Processed" ? "Processed" : "Original";
  return Response.json(await getStackTemplate(targetOf(request), stackIdQuery(request), stage));
});
