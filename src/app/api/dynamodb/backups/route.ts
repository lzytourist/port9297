import { HttpError, readJson, route, targetOf } from "@/server/http";
import { backupNameParam, obj, restoreParam, str, tableNameParam } from "@/server/routes/dynamodb";
import { createBackup, deleteBackup, listBackups, restoreFromBackup, restoreToPointInTime } from "@/server/services/dynamodb-extras";

/** Lists backups, of one table with `?table=`. */
export const GET = route(async (request) => {
  const table = new URL(request.url).searchParams.get("table");
  return Response.json({ backups: await listBackups(targetOf(request), table ? tableNameParam(table) : undefined) });
});

/**
 * Body `{ action: "create", table, name }`, `{ action: "restore", backupArn, restore }` or
 * `{ action: "restorePointInTime", source, time: ISO | null, restore }`.
 */
export const POST = route(async (request) => {
  const target = targetOf(request);
  const body = obj(await readJson(request)) ?? {};
  if (body.action === "create") {
    return Response.json(await createBackup(target, tableNameParam(body.table), backupNameParam(body.name)), { status: 201 });
  }
  if (body.action === "restore") {
    if (!str(body.backupArn).startsWith("arn:aws:dynamodb:")) throw new HttpError(400, "InvalidBackup", "Choose a backup.");
    await restoreFromBackup(target, str(body.backupArn), restoreParam(body.restore));
    return new Response(null, { status: 204 });
  }
  if (body.action === "restorePointInTime") {
    const time = body.time === null ? null : str(body.time);
    if (time !== null && Number.isNaN(Date.parse(time))) throw new HttpError(400, "InvalidTime", "Enter a valid date and time.");
    await restoreToPointInTime(target, tableNameParam(body.source), time && new Date(time).toISOString(), restoreParam(body.restore));
    return new Response(null, { status: 204 });
  }
  throw new HttpError(400, "UnknownAction", "Unknown action.");
});

/** Deletes a backup: `?arn=`. */
export const DELETE = route(async (request) => {
  const arn = new URL(request.url).searchParams.get("arn") ?? "";
  if (!arn.startsWith("arn:aws:dynamodb:")) throw new HttpError(400, "InvalidBackup", "Choose a backup.");
  await deleteBackup(targetOf(request), arn);
  return new Response(null, { status: 204 });
});
