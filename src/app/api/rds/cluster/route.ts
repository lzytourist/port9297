import { readJson, route, targetOf } from "@/server/http";
import { deleteDatabaseQuery, idQueryParam, modifyClusterParam, obj, stateActionParam } from "@/server/routes/rds";
import { changeDatabaseState, deleteDatabase, getCluster, modifyCluster } from "@/server/services/rds";

export const GET = route(async (request) => Response.json(await getCluster(targetOf(request), idQueryParam(request, "id", "DB cluster identifier"))));

export const POST = route(async (request) => {
  const body = obj(await readJson<unknown>(request));
  const id = idQueryParam(request, "id", "DB cluster identifier");
  const action = stateActionParam(body.action, ["start", "stop", "failover"]);
  await changeDatabaseState(targetOf(request), { kind: "cluster", id, action });
  return new Response(null, { status: 204 });
});

export const PATCH = route(async (request) => {
  const body = await readJson<unknown>(request);
  await modifyCluster(targetOf(request), modifyClusterParam(body));
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  const { id, skipFinalSnapshot, finalSnapshotId } = deleteDatabaseQuery(request);
  await deleteDatabase(targetOf(request), { kind: "cluster", id, skipFinalSnapshot, finalSnapshotId });
  return new Response(null, { status: 204 });
});
