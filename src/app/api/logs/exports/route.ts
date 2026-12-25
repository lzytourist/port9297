import { readJson, route, targetOf } from "@/server/http";
import { exportParam } from "@/server/routes/logs";
import { cancelExportTask, createExportTask, listExportTasks } from "@/server/services/logs";

export const GET = route(async (request) => Response.json({ tasks: await listExportTasks(targetOf(request)) }));

/** Body: `{ group, from, to, streamPrefix?, bucket, prefix? }` (times in epoch ms). */
export const POST = route(async (request) => Response.json(await createExportTask(targetOf(request), exportParam(await readJson(request))), { status: 201 }));

/** `?id=`: cancels a pending or running export. */
export const DELETE = route(async (request) => {
  await cancelExportTask(targetOf(request), new URL(request.url).searchParams.get("id") ?? "");
  return new Response(null, { status: 204 });
});
