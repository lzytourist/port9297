import "server-only";
import {
  eventDataStoreFormError,
  LOOKUP_ATTRIBUTE_KEYS,
  READ_WRITE_TYPES,
  trailFormError,
  type LookupAttributeKey,
  type ReadWriteType,
  type TagPair,
} from "@/lib/cloudtrail";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj } from "@/server/routes/sqs";
import {
  createEventDataStore,
  createTrail,
  deleteEventDataStore,
  deleteTrail,
  getTrail,
  listEventDataStores,
  listTrails,
  lookupEvents,
  readDeliveredTrailLog,
  toggleEventDataStoreIngestion,
  updateTrail,
} from "@/server/services/cloudtrail";
import { listBuckets } from "@/server/services/s3";

const bad = (m: string) => new HttpError(400, "ValidationException", m);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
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

const VALID_LOOKUP = new Set<string>(LOOKUP_ATTRIBUTE_KEYS);
const VALID_RW = new Set<string>(READ_WRITE_TYPES);

export const dashboardGET = route(async (request) => {
  const t = targetOf(request);
  const [trails, events, eventDataStores] = await Promise.all([
    listTrails(t).catch(() => []),
    lookupEvents(t, { maxResults: 10 }).catch(() => []),
    listEventDataStores(t).catch(() => []),
  ]);
  return Response.json({
    counts: {
      trails: trails.length,
      activeTrails: trails.filter((tr) => tr.isLogging).length,
      eventDataStores: eventDataStores.length,
    },
    trails: trails.slice(0, 10),
    recentEvents: events,
  });
});

export const eventsGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const keyRaw = str(url.searchParams.get("attributeKey"));
  const attributeKey = VALID_LOOKUP.has(keyRaw) ? (keyRaw as LookupAttributeKey) : undefined;
  const attributeValue = str(url.searchParams.get("attributeValue")) || undefined;
  const maxResults = Number(url.searchParams.get("maxResults")) || 50;
  return Response.json(await lookupEvents(t, { attributeKey, attributeValue, maxResults }));
});

export const trailsGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  if (url.searchParams.get("options") === "1") {
    const buckets = await listBuckets(t).catch(() => []);
    return Response.json({ buckets: buckets.map((b) => ({ name: b.name })) });
  }
  return Response.json(await listTrails(t));
});

export const trailsPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const name = str(b.name);
  const s3BucketName = str(b.s3BucketName);
  check(trailFormError({ name, s3BucketName }));
  const rwRaw = str(b.readWriteType);
  const readWriteType: ReadWriteType = VALID_RW.has(rwRaw) ? (rwRaw as ReadWriteType) : "All";

  return Response.json(
    await createTrail(t, {
      name,
      s3BucketName,
      createBucket: b.createBucket === true,
      s3KeyPrefix: str(b.s3KeyPrefix) || undefined,
      isMultiRegionTrail: b.isMultiRegionTrail !== false,
      includeGlobalServiceEvents: b.includeGlobalServiceEvents !== false,
      enableLogFileValidation: b.enableLogFileValidation === true,
      readWriteType,
      startLogging: b.startLogging !== false,
      tags: tagsOf(b.tags),
    }),
    { status: 201 },
  );
});

export const trailGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const name = need(str(url.searchParams.get("name")), "a trail name");
  const logKey = str(url.searchParams.get("logKey"));
  if (logKey) {
    const tr = await getTrail(t, name);
    const content = await readDeliveredTrailLog(t, tr.s3BucketName, logKey);
    return Response.json({ key: logKey, content });
  }
  return Response.json(await getTrail(t, name));
});

export const trailPATCH = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const name = need(str(b.name), "a trail name");
  const kind = str(b.kind);

  if (kind === "start-logging" || kind === "stop-logging") {
    await updateTrail(t, { name, kind });
  } else if (kind === "settings") {
    await updateTrail(t, {
      name,
      kind: "settings",
      isMultiRegionTrail: b.isMultiRegionTrail !== false,
      includeGlobalServiceEvents: b.includeGlobalServiceEvents !== false,
      enableLogFileValidation: b.enableLogFileValidation === true,
      s3KeyPrefix: typeof b.s3KeyPrefix === "string" ? b.s3KeyPrefix.trim() : undefined,
    });
  } else if (kind === "event-selectors") {
    const rwRaw = str(b.readWriteType);
    const readWriteType: ReadWriteType = VALID_RW.has(rwRaw) ? (rwRaw as ReadWriteType) : "All";
    await updateTrail(t, {
      name,
      kind: "event-selectors",
      readWriteType,
      includeManagementEvents: b.includeManagementEvents !== false,
    });
  } else if (kind === "tags") {
    await updateTrail(t, { name, kind: "tags", tags: tagsOf(b.tags) });
  } else {
    throw bad("Unknown trail action.");
  }
  return Response.json({ ok: true });
});

export const trailDELETE = route(async (request) => {
  const b = obj(await readJson<unknown>(request));
  await deleteTrail(targetOf(request), need(str(b.name), "a trail name"));
  return Response.json({ ok: true });
});

export const eventDataStoresGET = route(async (request) =>
  Response.json(await listEventDataStores(targetOf(request))),
);

export const eventDataStoresPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const name = str(b.name);
  const retentionPeriod = Math.round(num(b.retentionPeriod, 90));
  check(eventDataStoreFormError({ name, retentionPeriod }));
  return Response.json(
    await createEventDataStore(t, {
      name,
      multiRegionEnabled: b.multiRegionEnabled !== false,
      retentionPeriod,
      terminationProtectionEnabled: b.terminationProtectionEnabled === true,
    }),
    { status: 201 },
  );
});

export const eventDataStoresPATCH = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const arn = need(str(b.arn), "an event data store ARN");
  await toggleEventDataStoreIngestion(t, arn, b.ingesting === true);
  return Response.json({ ok: true });
});

export const eventDataStoresDELETE = route(async (request) => {
  const b = obj(await readJson<unknown>(request));
  await deleteEventDataStore(targetOf(request), need(str(b.arn), "an event data store ARN"), true);
  return Response.json({ ok: true });
});
