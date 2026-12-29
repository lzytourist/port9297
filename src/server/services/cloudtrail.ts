import "server-only";
import zlib from "node:zlib";
import {
  AddTagsCommand,
  CreateEventDataStoreCommand,
  CreateTrailCommand,
  DeleteEventDataStoreCommand,
  DeleteTrailCommand,
  DescribeTrailsCommand,
  GetEventSelectorsCommand,
  GetTrailCommand,
  GetTrailStatusCommand,
  ListEventDataStoresCommand,
  ListTagsCommand,
  LookupEventsCommand,
  PutEventSelectorsCommand,
  RemoveTagsCommand,
  StartEventDataStoreIngestionCommand,
  StartLoggingCommand,
  StopEventDataStoreIngestionCommand,
  StopLoggingCommand,
  UpdateEventDataStoreCommand,
  UpdateTrailCommand,
  type CloudTrailClient,
  type LookupAttributeKey as SdkLookupAttributeKey,
  type ReadWriteType as SdkReadWriteType,
  type Trail,
} from "@aws-sdk/client-cloudtrail";
import {
  CreateBucketCommand,
  GetBucketPolicyCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutBucketPolicyCommand,
} from "@aws-sdk/client-s3";
import { consoleHrefForResource } from "@/lib/cloudformation";
import {
  buildCloudTrailBucketPolicyStatements,
  parseCloudTrailEventJson,
  type CloudTrailEventItem,
  type DeliveredTrailLogItem,
  type EventDataStoreItem,
  type LookupAttributeKey,
  type ReadWriteType,
  type TagPair,
  type TrailDetails,
  type TrailSummaryItem,
} from "@/lib/cloudtrail";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";

type Target = { port: number; region: string };
const ct = (t: Target) => getClient("cloudtrail", t.port, t.region);
const iso = (d?: Date) => (d ? d.toISOString() : undefined);

/** Ensures the S3 bucket exists (if requested) and merges the CloudTrail bucket policy statements. */
export async function applyCloudTrailBucketPolicy(t: Target, bucketName: string, createIfMissing = false) {
  const s3 = await getClient("s3", t.port, t.region);
  if (createIfMissing) {
    await s3.send(new CreateBucketCommand({ Bucket: bucketName })).catch((err: { name?: string }) => {
      if (err.name !== "BucketAlreadyOwnedByYou" && err.name !== "BucketAlreadyExists") throw err;
    });
  }

  const needed = buildCloudTrailBucketPolicyStatements(bucketName);
  let doc: { Version: string; Statement: Record<string, unknown>[] } = { Version: "2012-10-17", Statement: [] };
  try {
    const existing = await s3.send(new GetBucketPolicyCommand({ Bucket: bucketName }));
    if (existing.Policy) {
      const parsed = JSON.parse(existing.Policy) as { Version?: string; Statement?: unknown };
      const stmts = Array.isArray(parsed.Statement)
        ? (parsed.Statement as Record<string, unknown>[])
        : parsed.Statement
          ? [parsed.Statement as Record<string, unknown>]
          : [];
      doc = { Version: parsed.Version ?? "2012-10-17", Statement: stmts };
    }
  } catch {
    // NoSuchBucketPolicy
  }

  for (const stmt of needed) {
    const idx = doc.Statement.findIndex((s) => s.Sid === stmt.Sid);
    if (idx >= 0) doc.Statement[idx] = stmt;
    else doc.Statement.push(stmt);
  }

  await s3.send(new PutBucketPolicyCommand({ Bucket: bucketName, Policy: JSON.stringify(doc) }));
}

async function readTrailTags(client: CloudTrailClient, arn: string): Promise<TagPair[]> {
  if (!arn) return [];
  try {
    const res = await client.send(new ListTagsCommand({ ResourceIdList: [arn] }));
    return (res.ResourceTagList?.[0]?.TagsList ?? [])
      .filter((x) => Boolean(x.Key))
      .map((x) => ({ key: x.Key!, value: x.Value ?? "" }))
      .sort((a, b) => a.key.localeCompare(b.key));
  } catch {
    return [];
  }
}

async function toSummary(client: CloudTrailClient, tr: Trail): Promise<TrailSummaryItem> {
  const name = tr.Name ?? "";
  const status = name
    ? await client.send(new GetTrailStatusCommand({ Name: name })).catch(() => null)
    : null;
  return {
    name,
    arn: tr.TrailARN ?? "",
    s3BucketName: tr.S3BucketName ?? "",
    s3KeyPrefix: tr.S3KeyPrefix || undefined,
    homeRegion: tr.HomeRegion ?? "",
    isMultiRegionTrail: Boolean(tr.IsMultiRegionTrail),
    includeGlobalServiceEvents: tr.IncludeGlobalServiceEvents !== false,
    logFileValidationEnabled: Boolean(tr.LogFileValidationEnabled),
    isLogging: Boolean(status?.IsLogging),
    latestDeliveryTime: iso(status?.LatestDeliveryTime),
    latestDeliveryError: status?.LatestDeliveryError || undefined,
    cloudWatchLogsLogGroupArn: tr.CloudWatchLogsLogGroupArn || undefined,
  };
}

export async function countTrails(t: Target): Promise<number> {
  const res = await (await ct(t)).send(new DescribeTrailsCommand({})).catch(() => null);
  return res?.trailList?.length ?? 0;
}

export async function listTrails(t: Target): Promise<TrailSummaryItem[]> {
  const client = await ct(t);
  const res = await client.send(new DescribeTrailsCommand({}));
  const list = await Promise.all((res.trailList ?? []).map((tr) => toSummary(client, tr)));
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

export async function listDeliveredTrailLogs(
  t: Target,
  bucketName: string,
  keyPrefix?: string,
): Promise<DeliveredTrailLogItem[]> {
  if (!bucketName) return [];
  const s3 = await getClient("s3", t.port, t.region);
  const cleanPrefix = keyPrefix ? `${keyPrefix.replace(/^\/+|\/+$/g, "")}/AWSLogs/` : "AWSLogs/";
  const res = await s3
    .send(new ListObjectsV2Command({ Bucket: bucketName, Prefix: cleanPrefix, MaxKeys: 50 }))
    .catch(() => null);
  return (res?.Contents ?? [])
    .filter((o) => Boolean(o.Key))
    .map((o) => ({ key: o.Key!, size: o.Size ?? 0, lastModified: iso(o.LastModified) }))
    .sort((a, b) => (b.lastModified ?? "").localeCompare(a.lastModified ?? ""));
}

export async function readDeliveredTrailLog(t: Target, bucketName: string, key: string): Promise<string> {
  const s3 = await getClient("s3", t.port, t.region);
  const res = await s3.send(new GetObjectCommand({ Bucket: bucketName, Key: key }));
  const bytes = res.Body ? await res.Body.transformToByteArray() : new Uint8Array();
  const buf = Buffer.from(bytes);
  const isGz = key.endsWith(".gz") || (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b);
  const rawText = (isGz ? zlib.gunzipSync(buf) : buf).toString("utf8");
  try {
    return JSON.stringify(JSON.parse(rawText), null, 2);
  } catch {
    return rawText;
  }
}

export async function getTrail(t: Target, name: string): Promise<TrailDetails> {
  const client = await ct(t);
  let res;
  try {
    res = await client.send(new GetTrailCommand({ Name: name }));
  } catch (err) {
    if ((err as { name?: string }).name === "TrailNotFoundException") {
      throw new HttpError(404, "TrailNotFoundException", `Trail '${name}' not found.`);
    }
    throw err;
  }
  const tr = res.Trail;
  if (!tr) throw new HttpError(404, "TrailNotFoundException", `Trail '${name}' not found.`);

  const [summary, selRes, tags, deliveredLogs] = await Promise.all([
    toSummary(client, tr),
    client.send(new GetEventSelectorsCommand({ TrailName: name })).catch(() => null),
    readTrailTags(client, tr.TrailARN ?? ""),
    listDeliveredTrailLogs(t, tr.S3BucketName ?? "", tr.S3KeyPrefix),
  ]);

  const firstSel = selRes?.EventSelectors?.[0];
  return {
    ...summary,
    readWriteType: (firstSel?.ReadWriteType as ReadWriteType) || "All",
    includeManagementEvents: firstSel?.IncludeManagementEvents !== false,
    deliveredLogs,
    tags,
  };
}

export interface CreateTrailInput {
  name: string;
  s3BucketName: string;
  createBucket?: boolean;
  s3KeyPrefix?: string;
  isMultiRegionTrail: boolean;
  includeGlobalServiceEvents: boolean;
  enableLogFileValidation: boolean;
  readWriteType: ReadWriteType;
  startLogging: boolean;
  tags: TagPair[];
}

export async function createTrail(t: Target, input: CreateTrailInput): Promise<{ name: string; arn: string }> {
  const client = await ct(t);
  await applyCloudTrailBucketPolicy(t, input.s3BucketName.trim(), Boolean(input.createBucket));

  const res = await client.send(
    new CreateTrailCommand({
      Name: input.name.trim(),
      S3BucketName: input.s3BucketName.trim(),
      ...(input.s3KeyPrefix?.trim() ? { S3KeyPrefix: input.s3KeyPrefix.trim() } : {}),
      IsMultiRegionTrail: input.isMultiRegionTrail,
      IncludeGlobalServiceEvents: input.includeGlobalServiceEvents,
      EnableLogFileValidation: input.enableLogFileValidation,
      ...(input.tags.length ? { TagsList: input.tags.map((x) => ({ Key: x.key, Value: x.value })) } : {}),
    }),
  );

  const trailName = res.Name ?? input.name.trim();
  if (input.readWriteType !== "All") {
    await client.send(
      new PutEventSelectorsCommand({
        TrailName: trailName,
        EventSelectors: [{ ReadWriteType: input.readWriteType as SdkReadWriteType, IncludeManagementEvents: true }],
      }),
    );
  }
  if (input.startLogging !== false) {
    await client.send(new StartLoggingCommand({ Name: trailName }));
  }
  return { name: trailName, arn: res.TrailARN ?? "" };
}

export async function updateTrail(
  t: Target,
  input:
    | { name: string; kind: "start-logging" | "stop-logging" }
    | {
        name: string;
        kind: "settings";
        isMultiRegionTrail: boolean;
        includeGlobalServiceEvents: boolean;
        enableLogFileValidation: boolean;
        s3KeyPrefix?: string;
      }
    | { name: string; kind: "event-selectors"; readWriteType: ReadWriteType; includeManagementEvents: boolean }
    | { name: string; kind: "tags"; tags: TagPair[] },
) {
  const client = await ct(t);
  if (input.kind === "start-logging") {
    await client.send(new StartLoggingCommand({ Name: input.name }));
    return;
  }
  if (input.kind === "stop-logging") {
    await client.send(new StopLoggingCommand({ Name: input.name }));
    return;
  }
  if (input.kind === "settings") {
    await client.send(
      new UpdateTrailCommand({
        Name: input.name,
        IsMultiRegionTrail: input.isMultiRegionTrail,
        IncludeGlobalServiceEvents: input.includeGlobalServiceEvents,
        EnableLogFileValidation: input.enableLogFileValidation,
        ...(input.s3KeyPrefix !== undefined ? { S3KeyPrefix: input.s3KeyPrefix } : {}),
      }),
    );
    return;
  }
  if (input.kind === "event-selectors") {
    await client.send(
      new PutEventSelectorsCommand({
        TrailName: input.name,
        EventSelectors: [
          {
            ReadWriteType: input.readWriteType as SdkReadWriteType,
            IncludeManagementEvents: input.includeManagementEvents,
          },
        ],
      }),
    );
    return;
  }
  if (input.kind !== "tags") return;
  const tr = await client.send(new GetTrailCommand({ Name: input.name }));
  const arn = tr.Trail?.TrailARN;
  if (!arn) throw new HttpError(404, "TrailNotFoundException", `Trail '${input.name}' not found.`);
  const current = await readTrailTags(client, arn);
  const keep = new Set(input.tags.map((x) => x.key));
  const remove = current.filter((x) => !keep.has(x.key));
  if (remove.length) {
    await client.send(
      new RemoveTagsCommand({
        ResourceId: arn,
        TagsList: remove.map((x) => ({ Key: x.key, Value: x.value })),
      }),
    );
  }
  if (input.tags.length) {
    await client.send(
      new AddTagsCommand({
        ResourceId: arn,
        TagsList: input.tags.map((x) => ({ Key: x.key, Value: x.value })),
      }),
    );
  }
}

export async function deleteTrail(t: Target, name: string) {
  const client = await ct(t);
  await client.send(new StopLoggingCommand({ Name: name })).catch(() => undefined);
  await client.send(new DeleteTrailCommand({ Name: name }));
}

// ---------- Event History (LookupEvents) ----------

export async function lookupEvents(
  t: Target,
  input: { attributeKey?: LookupAttributeKey; attributeValue?: string; maxResults?: number } = {},
): Promise<CloudTrailEventItem[]> {
  const client = await ct(t);
  const res = await client.send(
    new LookupEventsCommand({
      MaxResults: Math.min(50, Math.max(1, input.maxResults ?? 50)),
      ...(input.attributeKey && input.attributeValue?.trim()
        ? {
            LookupAttributes: [
              {
                AttributeKey: input.attributeKey as SdkLookupAttributeKey,
                AttributeValue: input.attributeValue.trim(),
              },
            ],
          }
        : {}),
    }),
  );

  return (res.Events ?? []).map((e) => ({
    eventId: e.EventId ?? "",
    eventName: e.EventName ?? "",
    eventSource: e.EventSource ?? "",
    eventTime: iso(e.EventTime),
    username: e.Username ?? "-",
    accessKeyId: e.AccessKeyId,
    readOnly: e.ReadOnly === "true",
    resources: (e.Resources ?? []).map((r) => ({
      resourceType: r.ResourceType,
      resourceName: r.ResourceName,
      consoleHref: r.ResourceType ? consoleHrefForResource(r.ResourceType, r.ResourceName) : null,
    })),
    rawEvent: e.CloudTrailEvent,
    parsedEvent: parseCloudTrailEventJson(e.CloudTrailEvent),
  }));
}

// ---------- CloudTrail Lake Event Data Stores ----------

export async function listEventDataStores(t: Target): Promise<EventDataStoreItem[]> {
  const res = await (await ct(t)).send(new ListEventDataStoresCommand({})).catch(() => null);
  return (res?.EventDataStores ?? [])
    .map((s) => {
      const arn = s.EventDataStoreArn ?? "";
      return {
        arn,
        id: arn.includes("/") ? arn.split("/").pop() ?? arn : arn,
        name: s.Name ?? "",
        status: s.Status ?? "ENABLED",
        multiRegionEnabled: Boolean(s.MultiRegionEnabled),
        retentionPeriod: s.RetentionPeriod ?? 2557,
        terminationProtectionEnabled: Boolean(s.TerminationProtectionEnabled),
        createdTimestamp: iso(s.CreatedTimestamp),
        updatedTimestamp: iso(s.UpdatedTimestamp),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createEventDataStore(
  t: Target,
  input: { name: string; multiRegionEnabled: boolean; retentionPeriod: number; terminationProtectionEnabled: boolean },
): Promise<{ arn: string }> {
  const res = await (await ct(t)).send(
    new CreateEventDataStoreCommand({
      Name: input.name.trim(),
      MultiRegionEnabled: input.multiRegionEnabled,
      RetentionPeriod: input.retentionPeriod,
      TerminationProtectionEnabled: input.terminationProtectionEnabled,
    }),
  );
  return { arn: res.EventDataStoreArn ?? "" };
}

export async function toggleEventDataStoreIngestion(t: Target, arn: string, ingesting: boolean) {
  const client = await ct(t);
  if (ingesting) await client.send(new StartEventDataStoreIngestionCommand({ EventDataStore: arn }));
  else await client.send(new StopEventDataStoreIngestionCommand({ EventDataStore: arn }));
}

export async function deleteEventDataStore(t: Target, arn: string, forceDisableProtection = true) {
  const client = await ct(t);
  if (forceDisableProtection) {
    await client
      .send(new UpdateEventDataStoreCommand({ EventDataStore: arn, TerminationProtectionEnabled: false }))
      .catch(() => undefined);
  }
  await client.send(new DeleteEventDataStoreCommand({ EventDataStore: arn }));
}
