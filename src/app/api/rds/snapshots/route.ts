import { readJson, route, targetOf } from "@/server/http";
import { createSnapshotParam, idQueryParam, kindParam, obj, restoreSnapshotParam } from "@/server/routes/rds";
import { createSnapshot, deleteSnapshot, listSnapshots, restoreSnapshot } from "@/server/services/rds-extras";

export const GET = route(async (request) => Response.json({ snapshots: await listSnapshots(targetOf(request)) }));

export const POST = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  if (body.action === "restore") {
    return Response.json(await restoreSnapshot(t, restoreSnapshotParam(body)), { status: 201 });
  }
  return Response.json(await createSnapshot(t, createSnapshotParam(body)), { status: 201 });
});

export const DELETE = route(async (request) => {
  const params = new URL(request.url).searchParams;
  const kind = kindParam(params.get("kind"));
  const snapshotId = idQueryParam(request, "id", "Snapshot identifier");
  await deleteSnapshot(targetOf(request), { kind, snapshotId });
  return new Response(null, { status: 204 });
});
