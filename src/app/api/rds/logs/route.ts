import { route, targetOf } from "@/server/http";
import { idQueryParam } from "@/server/routes/rds";
import { downloadLogFile, listLogFiles } from "@/server/services/rds-extras";

export const GET = route(async (request) => {
  const t = targetOf(request);
  const id = idQueryParam(request, "id", "DB instance identifier");
  const file = new URL(request.url).searchParams.get("file");
  if (file) return Response.json(await downloadLogFile(t, id, file));
  return Response.json({ files: await listLogFiles(t, id) });
});
