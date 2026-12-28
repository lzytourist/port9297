import { readJson, route, targetOf } from "@/server/http";
import { deleteDatabaseQuery, idQueryParam, modifyInstanceParam, obj, stateActionParam } from "@/server/routes/rds";
import { changeDatabaseState, deleteDatabase, getInstance, modifyInstance } from "@/server/services/rds";

export const GET = route(async (request) => Response.json(await getInstance(targetOf(request), idQueryParam(request, "id", "DB instance identifier"))));

export const POST = route(async (request) => {
  const body = obj(await readJson<unknown>(request));
  const id = idQueryParam(request, "id", "DB instance identifier");
  const action = stateActionParam(body.action, ["start", "stop", "reboot"]);
  await changeDatabaseState(targetOf(request), { kind: "instance", id, action });
  return new Response(null, { status: 204 });
});

export const PATCH = route(async (request) => {
  const body = await readJson<unknown>(request);
  await modifyInstance(targetOf(request), modifyInstanceParam(body));
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  const { id, skipFinalSnapshot, finalSnapshotId } = deleteDatabaseQuery(request);
  await deleteDatabase(targetOf(request), { kind: "instance", id, skipFinalSnapshot, finalSnapshotId });
  return new Response(null, { status: 204 });
});
