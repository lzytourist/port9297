import "server-only";
import {
  pipeFormError,
  scheduleFormError,
  scheduleGroupFormError,
  type FlexibleWindowMode,
  type TagPair,
} from "@/lib/scheduler-pipes";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj } from "@/server/routes/sqs";
import {
  createPipe,
  createSchedule,
  createScheduleGroup,
  deletePipe,
  deleteSchedule,
  deleteScheduleGroup,
  getPipe,
  getSchedule,
  listConnectableResources,
  listPipes,
  listScheduleGroups,
  listSchedules,
  setScheduleEnabled,
  startPipe,
  stopPipe,
  updatePipe,
  updatePipeTags,
  updateSchedule,
  updateScheduleGroupTags,
} from "@/server/services/scheduler-pipes";

const bad = (m: string) => new HttpError(400, "ValidationException", m);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const rawStr = (v: unknown) => (typeof v === "string" ? v : "");
const numOpt = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const need = (v: string, label: string) => {
  if (!v) throw bad(`Specify ${label}.`);
  return v;
};
const check = (problem: string | null) => {
  if (problem) throw bad(problem);
};
const tagsOf = (v: unknown): TagPair[] =>
  (Array.isArray(v) ? v : [])
    .map((x) => ({ key: str(obj(x).key), value: typeof obj(x).value === "string" ? (obj(x).value as string) : "" }))
    .filter((t) => Boolean(t.key));
const strArray = (v: unknown): string[] =>
  (Array.isArray(v) ? v : []).map((x) => rawStr(x).trim()).filter(Boolean);

// ---------- Schedule Groups ----------

export const scheduleGroupsGET = route(async (request) => {
  const t = targetOf(request);
  return Response.json(await listScheduleGroups(t));
});

export const scheduleGroupsPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const name = str(b.name);
  check(scheduleGroupFormError(name));
  return Response.json(await createScheduleGroup(t, { name, tags: tagsOf(b.tags) }), { status: 201 });
});

export const scheduleGroupsPATCH = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const arn = need(str(b.arn), "a schedule group ARN");
  return Response.json({ tags: await updateScheduleGroupTags(t, arn, tagsOf(b.tags)) });
});

export const scheduleGroupsDELETE = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const name = need(str(url.searchParams.get("name")), "a schedule group name");
  await deleteScheduleGroup(t, name);
  return Response.json({ deleted: true });
});

// ---------- Schedules ----------

export const schedulesGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  if (url.searchParams.get("options") === "1") {
    const [groups, resources] = await Promise.all([
      listScheduleGroups(t).catch(() => []),
      listConnectableResources(t),
    ]);
    return Response.json({
      groups: groups.map((g) => ({ name: g.name })),
      resources,
    });
  }
  const name = str(url.searchParams.get("name"));
  const group = str(url.searchParams.get("group")) || "default";
  if (name) return Response.json(await getSchedule(t, name, group));
  return Response.json(await listSchedules(t, str(url.searchParams.get("group")) || undefined));
});

export const schedulesPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const name = str(b.name);
  const scheduleExpression = str(b.scheduleExpression);
  const targetArn = str(b.targetArn);
  const flexibleWindowMode: FlexibleWindowMode = str(b.flexibleWindowMode) === "FLEXIBLE" ? "FLEXIBLE" : "OFF";
  const flexibleWindowMinutes = numOpt(b.flexibleWindowMinutes);
  const targetInput = rawStr(b.targetInput);

  check(
    scheduleFormError({
      name,
      scheduleExpression,
      targetArn,
      flexibleWindowMode,
      flexibleWindowMinutes,
      targetInput,
    }),
  );

  return Response.json(
    await createSchedule(t, {
      name,
      groupName: str(b.groupName) || "default",
      description: str(b.description) || undefined,
      state: str(b.state) === "DISABLED" ? "DISABLED" : "ENABLED",
      scheduleExpression,
      scheduleExpressionTimezone: str(b.scheduleExpressionTimezone) || "UTC",
      flexibleWindowMode,
      flexibleWindowMinutes,
      actionAfterCompletion: str(b.actionAfterCompletion) === "DELETE" ? "DELETE" : "NONE",
      targetArn,
      targetRoleArn: str(b.targetRoleArn) || undefined,
      targetInput: targetInput.trim() ? targetInput : undefined,
      deadLetterArn: str(b.deadLetterArn) || undefined,
      maximumRetryAttempts: numOpt(b.maximumRetryAttempts),
      maximumEventAgeSeconds: numOpt(b.maximumEventAgeSeconds),
      sqsMessageGroupId: str(b.sqsMessageGroupId) || undefined,
    }),
    { status: 201 },
  );
});

export const schedulesPATCH = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const name = need(str(b.name), "a schedule name");
  const groupName = str(b.groupName) || "default";

  if (str(b.kind) === "toggle-state") {
    return Response.json(await setScheduleEnabled(t, name, groupName, b.enabled === true));
  }

  const scheduleExpression = str(b.scheduleExpression);
  const targetArn = str(b.targetArn);
  const flexibleWindowMode: FlexibleWindowMode = str(b.flexibleWindowMode) === "FLEXIBLE" ? "FLEXIBLE" : "OFF";
  const flexibleWindowMinutes = numOpt(b.flexibleWindowMinutes);
  const targetInput = rawStr(b.targetInput);

  check(
    scheduleFormError({
      name,
      scheduleExpression,
      targetArn,
      flexibleWindowMode,
      flexibleWindowMinutes,
      targetInput,
    }),
  );

  return Response.json(
    await updateSchedule(t, {
      name,
      groupName,
      description: typeof b.description === "string" ? b.description : undefined,
      state: str(b.state) === "DISABLED" ? "DISABLED" : "ENABLED",
      scheduleExpression,
      scheduleExpressionTimezone: str(b.scheduleExpressionTimezone) || "UTC",
      flexibleWindowMode,
      flexibleWindowMinutes,
      actionAfterCompletion: str(b.actionAfterCompletion) === "DELETE" ? "DELETE" : "NONE",
      targetArn,
      targetRoleArn: str(b.targetRoleArn) || undefined,
      targetInput: targetInput.trim() ? targetInput : undefined,
      deadLetterArn: str(b.deadLetterArn) || undefined,
      maximumRetryAttempts: numOpt(b.maximumRetryAttempts),
      maximumEventAgeSeconds: numOpt(b.maximumEventAgeSeconds),
      sqsMessageGroupId: str(b.sqsMessageGroupId) || undefined,
    }),
  );
});

export const schedulesDELETE = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const name = need(str(url.searchParams.get("name")), "a schedule name");
  const group = str(url.searchParams.get("group")) || "default";
  await deleteSchedule(t, name, group);
  return Response.json({ deleted: true });
});

// ---------- Pipes ----------

export const pipesGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  if (url.searchParams.get("options") === "1") {
    return Response.json(await listConnectableResources(t));
  }
  const name = str(url.searchParams.get("name"));
  if (name) return Response.json(await getPipe(t, name));
  return Response.json(await listPipes(t));
});

export const pipesPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const kind = str(b.kind) || "create";

  if (kind === "start") {
    const name = need(str(b.name), "a pipe name");
    return Response.json(await startPipe(t, name));
  }
  if (kind === "stop") {
    const name = need(str(b.name), "a pipe name");
    return Response.json(await stopPipe(t, name));
  }

  const name = str(b.name);
  const sourceArn = str(b.sourceArn);
  const targetArn = str(b.targetArn);
  const filterPatterns = strArray(b.filterPatterns);
  check(pipeFormError({ name, sourceArn, targetArn, filterPatterns }));

  return Response.json(
    await createPipe(t, {
      name,
      description: str(b.description) || undefined,
      desiredState: str(b.desiredState) === "STOPPED" ? "STOPPED" : "RUNNING",
      sourceArn,
      enrichmentArn: str(b.enrichmentArn) || undefined,
      targetArn,
      roleArn: str(b.roleArn) || undefined,
      batchSize: numOpt(b.batchSize),
      startingPosition: str(b.startingPosition) === "TRIM_HORIZON" ? "TRIM_HORIZON" : "LATEST",
      filterPatterns,
      targetInputTemplate: rawStr(b.targetInputTemplate).trim() ? rawStr(b.targetInputTemplate) : undefined,
      tags: tagsOf(b.tags),
    }),
    { status: 201 },
  );
});

export const pipesPATCH = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  if (str(b.kind) === "tags") {
    const arn = need(str(b.arn), "a pipe ARN");
    return Response.json({ tags: await updatePipeTags(t, arn, tagsOf(b.tags)) });
  }
  const name = need(str(b.name), "a pipe name");
  const sourceArn = str(b.sourceArn);
  const targetArn = str(b.targetArn);
  const filterPatterns = strArray(b.filterPatterns);
  check(pipeFormError({ name, sourceArn, targetArn, filterPatterns }));

  return Response.json(
    await updatePipe(t, {
      name,
      description: typeof b.description === "string" ? b.description : undefined,
      desiredState: str(b.desiredState) === "STOPPED" ? "STOPPED" : "RUNNING",
      sourceArn,
      enrichmentArn: typeof b.enrichmentArn === "string" ? b.enrichmentArn : undefined,
      targetArn,
      roleArn: str(b.roleArn) || undefined,
      batchSize: numOpt(b.batchSize),
      startingPosition: str(b.startingPosition) === "TRIM_HORIZON" ? "TRIM_HORIZON" : "LATEST",
      filterPatterns,
      targetInputTemplate: typeof b.targetInputTemplate === "string" ? b.targetInputTemplate : undefined,
    }),
  );
});

export const pipesDELETE = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const name = need(str(url.searchParams.get("name")), "a pipe name");
  await deletePipe(t, name);
  return Response.json({ deleted: true });
});
