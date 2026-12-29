import "server-only";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  CreateTableCommand,
  DescribeTableCommand,
  ListTablesCommand,
  PutItemCommand,
  ScanCommand,
  type AttributeDefinition,
  type AttributeValue,
  type KeySchemaElement,
} from "@aws-sdk/client-dynamodb";
import {
  CreateEventBusCommand,
  ListEventBusesCommand,
  ListRulesCommand,
  ListTargetsByRuleCommand,
  PutRuleCommand,
  PutTargetsCommand,
} from "@aws-sdk/client-eventbridge";
import {
  CreateRoleCommand,
  GetRolePolicyCommand,
  ListRolePoliciesCommand,
  ListRolesCommand,
  PutRolePolicyCommand,
} from "@aws-sdk/client-iam";
import {
  CreateFunctionCommand,
  GetFunctionCommand,
  ListFunctionsCommand,
  type Runtime,
} from "@aws-sdk/client-lambda";
import {
  ChangeResourceRecordSetsCommand,
  CreateHostedZoneCommand,
  ListHostedZonesCommand,
  ListResourceRecordSetsCommand,
  type RRType,
} from "@aws-sdk/client-route-53";
import {
  CreateBucketCommand,
  GetBucketVersioningCommand,
  GetObjectCommand,
  ListBucketsCommand,
  ListObjectsV2Command,
  PutBucketVersioningCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import {
  CreateSecretCommand,
  GetSecretValueCommand,
  ListSecretsCommand,
} from "@aws-sdk/client-secrets-manager";
import { CreateTopicCommand, GetTopicAttributesCommand, ListTopicsCommand } from "@aws-sdk/client-sns";
import {
  CreateQueueCommand,
  GetQueueAttributesCommand,
  ListQueuesCommand,
  type QueueAttributeName,
} from "@aws-sdk/client-sqs";
import {
  DescribeParametersCommand,
  GetParametersCommand,
  PutParameterCommand,
} from "@aws-sdk/client-ssm";
import {
  SNAPSHOT_SECTIONS,
  validateSnapshotBundle,
  type SnapshotBundle,
  type SnapshotImportReport,
  type SnapshotSection,
  type SnapshotSummaryItem,
} from "@/lib/platform";
import { cleanZoneId, isDefaultApexRecord } from "@/lib/route53";
import { fetchFromEmulator, getClient } from "@/server/aws/clients";
import { emulatorHome } from "@/server/emulator/config";
import { resetEmulator } from "@/server/emulator/manager";
import { HttpError } from "@/server/http";

type Target = { port: number; region: string };

const MAX_S3_OBJECT_BYTES = 2 * 1024 * 1024;
const PORTABLE_SQS_ATTRS: QueueAttributeName[] = [
  "VisibilityTimeout",
  "DelaySeconds",
  "MaximumMessageSize",
  "MessageRetentionPeriod",
  "ReceiveMessageWaitTimeSeconds",
  "FifoQueue",
  "ContentBasedDeduplication",
];

export function snapshotsDir(): string {
  return process.env.PORT9297_SNAPSHOTS_DIR ?? path.join(emulatorHome(), "port9297-snapshots");
}

function safeId(raw: string): string {
  const clean = raw.trim().replace(/[^a-zA-Z0-9_-]/g, "");
  if (!clean) throw new HttpError(400, "ValidationException", "Invalid snapshot ID.");
  return clean;
}

function toSummary(id: string, bundle: SnapshotBundle, sizeBytes: number): SnapshotSummaryItem {
  const totalResources = Object.values(bundle.counts ?? {}).reduce((a, b) => a + (Number(b) || 0), 0);
  return {
    id,
    name: bundle.name,
    description: bundle.description,
    createdAt: bundle.createdAt,
    sizeBytes,
    counts: bundle.counts ?? {},
    totalResources,
  };
}

export function listSavedSnapshots(): SnapshotSummaryItem[] {
  const dir = snapshotsDir();
  if (!fs.existsSync(dir)) return [];
  const items: SnapshotSummaryItem[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    const id = entry.name.slice(0, -5);
    const fullPath = path.join(dir, entry.name);
    try {
      const stat = fs.statSync(fullPath);
      const parsed = JSON.parse(fs.readFileSync(fullPath, "utf8")) as SnapshotBundle;
      if (!validateSnapshotBundle(parsed)) {
        items.push(toSummary(id, parsed, stat.size));
      }
    } catch {
      // ignore corrupted file
    }
  }
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getSavedSnapshot(id: string): { id: string; bundle: SnapshotBundle } {
  const clean = safeId(id);
  const fullPath = path.join(snapshotsDir(), `${clean}.json`);
  if (!fs.existsSync(fullPath)) {
    throw new HttpError(404, "NotFoundException", `Snapshot "${clean}" not found.`);
  }
  const bundle = JSON.parse(fs.readFileSync(fullPath, "utf8")) as SnapshotBundle;
  const err = validateSnapshotBundle(bundle);
  if (err) throw new HttpError(400, "ValidationException", err);
  return { id: clean, bundle };
}

export function saveSnapshotBundle(bundle: SnapshotBundle): SnapshotSummaryItem {
  const dir = snapshotsDir();
  fs.mkdirSync(dir, { recursive: true });
  const slug = bundle.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);
  const id = `${slug || "snapshot"}-${randomUUID().slice(0, 8)}`;
  const serialized = JSON.stringify(bundle, null, 2);
  const fullPath = path.join(dir, `${id}.json`);
  fs.writeFileSync(fullPath, serialized, "utf8");
  return toSummary(id, bundle, Buffer.byteLength(serialized, "utf8"));
}

export function deleteSavedSnapshot(id: string): void {
  const clean = safeId(id);
  const fullPath = path.join(snapshotsDir(), `${clean}.json`);
  if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
}

// ---------- Export Snapshot ----------

export async function exportSnapshot(
  t: Target,
  input: { name: string; description?: string; sections?: SnapshotSection[]; saveToDisk?: boolean },
): Promise<{ summary: SnapshotSummaryItem; bundle: SnapshotBundle }> {
  const wanted = new Set<SnapshotSection>(input.sections?.length ? input.sections : SNAPSHOT_SECTIONS);
  const data: SnapshotBundle["data"] = {};
  const counts: Record<string, number> = {};

  if (wanted.has("iam")) {
    try {
      const iam = await getClient("iam", t.port, t.region);
      const res = await iam.send(new ListRolesCommand({}));
      const roles = (res.Roles ?? []).filter((r) => r.RoleName && !r.RoleName.startsWith("AWSServiceRole"));
      const exported = await Promise.all(
        roles.map(async (r) => {
          const polList = await iam.send(new ListRolePoliciesCommand({ RoleName: r.RoleName! })).catch(() => null);
          const inlinePolicies = await Promise.all(
            (polList?.PolicyNames ?? []).map(async (pn) => {
              const p = await iam.send(new GetRolePolicyCommand({ RoleName: r.RoleName!, PolicyName: pn }));
              return { name: pn, document: decodeURIComponent(p.PolicyDocument ?? "{}") };
            }),
          );
          return {
            name: r.RoleName!,
            description: r.Description || undefined,
            assumeRolePolicyDocument: decodeURIComponent(r.AssumeRolePolicyDocument ?? "{}"),
            inlinePolicies,
          };
        }),
      );
      data.iamRoles = exported;
      counts.iamRoles = exported.length;
    } catch {
      counts.iamRoles = 0;
    }
  }

  if (wanted.has("s3")) {
    try {
      const s3 = await getClient("s3", t.port, t.region);
      const list = await s3.send(new ListBucketsCommand({}));
      const buckets = await Promise.all(
        (list.Buckets ?? [])
          .filter((b) => Boolean(b.Name))
          .map(async (b) => {
            const name = b.Name!;
            const ver = await s3.send(new GetBucketVersioningCommand({ Bucket: name })).catch(() => null);
            const objs = await s3.send(new ListObjectsV2Command({ Bucket: name, MaxKeys: 200 })).catch(() => null);
            const captured: { key: string; contentType?: string; bodyBase64: string }[] = [];
            for (const o of objs?.Contents ?? []) {
              if (!o.Key || (o.Size ?? 0) > MAX_S3_OBJECT_BYTES) continue;
              try {
                const got = await s3.send(new GetObjectCommand({ Bucket: name, Key: o.Key }));
                const bytes = got.Body ? await got.Body.transformToByteArray() : new Uint8Array();
                captured.push({
                  key: o.Key,
                  contentType: got.ContentType || undefined,
                  bodyBase64: Buffer.from(bytes).toString("base64"),
                });
              } catch {
                // skip unreadable object
              }
            }
            return { name, versioning: ver?.Status, objects: captured };
          }),
      );
      data.s3Buckets = buckets;
      counts.s3Buckets = buckets.length;
      counts.s3Objects = buckets.reduce((acc, b) => acc + b.objects.length, 0);
    } catch {
      counts.s3Buckets = 0;
    }
  }

  if (wanted.has("dynamodb")) {
    try {
      const ddb = await getClient("dynamodb", t.port, t.region);
      const list = await ddb.send(new ListTablesCommand({}));
      const tables = await Promise.all(
        (list.TableNames ?? []).map(async (name) => {
          const desc = await ddb.send(new DescribeTableCommand({ TableName: name }));
          const td = desc.Table!;
          const scan = await ddb.send(new ScanCommand({ TableName: name, Limit: 500 })).catch(() => null);
          return {
            name,
            attributeDefinitions: (td.AttributeDefinitions ?? []).map((a) => ({
              AttributeName: a.AttributeName ?? "",
              AttributeType: a.AttributeType ?? "S",
            })),
            keySchema: (td.KeySchema ?? []).map((k) => ({
              AttributeName: k.AttributeName ?? "",
              KeyType: k.KeyType ?? "HASH",
            })),
            billingMode:
              td.BillingModeSummary?.BillingMode === "PROVISIONED"
                ? ("PROVISIONED" as const)
                : ("PAY_PER_REQUEST" as const),
            items: (scan?.Items ?? []) as Record<string, unknown>[],
          };
        }),
      );
      data.dynamoTables = tables;
      counts.dynamoTables = tables.length;
      counts.dynamoItems = tables.reduce((acc, tbl) => acc + tbl.items.length, 0);
    } catch {
      counts.dynamoTables = 0;
    }
  }

  if (wanted.has("ssm")) {
    try {
      const ssm = await getClient("ssm", t.port, t.region);
      const desc = await ssm.send(new DescribeParametersCommand({ MaxResults: 50 }));
      const names = (desc.Parameters ?? []).map((p) => p.Name ?? "").filter(Boolean);
      const params: NonNullable<SnapshotBundle["data"]["ssmParameters"]> = [];
      for (let i = 0; i < names.length; i += 10) {
        const chunk = names.slice(i, i + 10);
        const got = await ssm.send(new GetParametersCommand({ Names: chunk, WithDecryption: true }));
        for (const p of got.Parameters ?? []) {
          if (!p.Name) continue;
          const meta = (desc.Parameters ?? []).find((m) => m.Name === p.Name);
          params.push({
            name: p.Name,
            type: (p.Type as "String" | "StringList" | "SecureString") ?? "String",
            value: p.Value ?? "",
            description: meta?.Description || undefined,
          });
        }
      }
      data.ssmParameters = params;
      counts.ssmParameters = params.length;
    } catch {
      counts.ssmParameters = 0;
    }
  }

  if (wanted.has("secrets")) {
    try {
      const sm = await getClient("secretsmanager", t.port, t.region);
      const list = await sm.send(new ListSecretsCommand({ MaxResults: 100 }));
      const secrets: NonNullable<SnapshotBundle["data"]["secrets"]> = [];
      for (const s of list.SecretList ?? []) {
        if (!s.Name) continue;
        try {
          const val = await sm.send(new GetSecretValueCommand({ SecretId: s.Name }));
          secrets.push({
            name: s.Name,
            description: s.Description || undefined,
            secretString: val.SecretString,
            secretBinaryBase64: val.SecretBinary ? Buffer.from(val.SecretBinary).toString("base64") : undefined,
          });
        } catch {
          // skip deleted/empty secret
        }
      }
      data.secrets = secrets;
      counts.secrets = secrets.length;
    } catch {
      counts.secrets = 0;
    }
  }

  if (wanted.has("sqs")) {
    try {
      const sqs = await getClient("sqs", t.port, t.region);
      const list = await sqs.send(new ListQueuesCommand({ MaxResults: 1000 }));
      const queues = await Promise.all(
        (list.QueueUrls ?? []).map(async (url) => {
          const name = url.split("/").pop() ?? url;
          const attrs = await sqs
            .send(new GetQueueAttributesCommand({ QueueUrl: url, AttributeNames: PORTABLE_SQS_ATTRS }))
            .catch(() => null);
          const cleanAttrs: Record<string, string> = {};
          for (const [k, v] of Object.entries(attrs?.Attributes ?? {})) {
            if (v !== undefined && v !== "") cleanAttrs[k] = v;
          }
          return { name, attributes: cleanAttrs };
        }),
      );
      data.sqsQueues = queues;
      counts.sqsQueues = queues.length;
    } catch {
      counts.sqsQueues = 0;
    }
  }

  if (wanted.has("sns")) {
    try {
      const sns = await getClient("sns", t.port, t.region);
      const list = await sns.send(new ListTopicsCommand({}));
      const topics = await Promise.all(
        (list.Topics ?? [])
          .filter((x) => Boolean(x.TopicArn))
          .map(async (x) => {
            const arn = x.TopicArn!;
            const name = arn.split(":").pop() ?? arn;
            const attrs = await sns.send(new GetTopicAttributesCommand({ TopicArn: arn })).catch(() => null);
            return { name, displayName: attrs?.Attributes?.DisplayName || undefined };
          }),
      );
      data.snsTopics = topics;
      counts.snsTopics = topics.length;
    } catch {
      counts.snsTopics = 0;
    }
  }

  if (wanted.has("lambda")) {
    try {
      const lambda = await getClient("lambda", t.port, t.region);
      const list = await lambda.send(new ListFunctionsCommand({ MaxItems: 100 }));
      const fns: NonNullable<SnapshotBundle["data"]["lambdaFunctions"]> = [];
      for (const f of list.Functions ?? []) {
        if (!f.FunctionName) continue;
        try {
          const got = await lambda.send(new GetFunctionCommand({ FunctionName: f.FunctionName }));
          const loc = got.Code?.Location;
          if (!loc) continue;
          const bytes = await fetchFromEmulator(t.port, loc);
          const cfg = got.Configuration!;
          fns.push({
            name: f.FunctionName,
            runtime: cfg.Runtime ?? "nodejs22.x",
            handler: cfg.Handler ?? "index.handler",
            role: cfg.Role ?? "",
            description: cfg.Description || undefined,
            timeout: cfg.Timeout,
            memorySize: cfg.MemorySize,
            environment: cfg.Environment?.Variables,
            zipBase64: Buffer.from(bytes).toString("base64"),
          });
        } catch {
          // skip unreadable function
        }
      }
      data.lambdaFunctions = fns;
      counts.lambdaFunctions = fns.length;
    } catch {
      counts.lambdaFunctions = 0;
    }
  }

  if (wanted.has("events")) {
    try {
      const eb = await getClient("events", t.port, t.region);
      const busesRes = await eb.send(new ListEventBusesCommand({}));
      const busNames = (busesRes.EventBuses ?? []).map((b) => b.Name ?? "").filter(Boolean);
      data.eventBuses = busNames.filter((n) => n !== "default").map((name) => ({ name }));
      const rules: NonNullable<SnapshotBundle["data"]["eventRules"]> = [];
      for (const bus of busNames) {
        const rRes = await eb.send(new ListRulesCommand({ EventBusName: bus })).catch(() => null);
        for (const r of rRes?.Rules ?? []) {
          if (!r.Name) continue;
          const tgts = await eb
            .send(new ListTargetsByRuleCommand({ EventBusName: bus, Rule: r.Name }))
            .catch(() => null);
          rules.push({
            bus,
            name: r.Name,
            description: r.Description || undefined,
            state: r.State === "DISABLED" ? "DISABLED" : "ENABLED",
            eventPattern: r.EventPattern,
            scheduleExpression: r.ScheduleExpression,
            targets: (tgts?.Targets ?? [])
              .filter((x) => Boolean(x.Id && x.Arn))
              .map((x) => ({ id: x.Id!, arn: x.Arn!, roleArn: x.RoleArn, input: x.Input })),
          });
        }
      }
      data.eventRules = rules;
      counts.eventBuses = data.eventBuses.length;
      counts.eventRules = rules.length;
    } catch {
      counts.eventRules = 0;
    }
  }

  if (wanted.has("route53")) {
    try {
      const r53 = await getClient("route53", t.port, t.region);
      const zonesRes = await r53.send(new ListHostedZonesCommand({}));
      const zones: NonNullable<SnapshotBundle["data"]["hostedZones"]> = [];
      for (const z of zonesRes.HostedZones ?? []) {
        if (!z.Id || !z.Name || z.Config?.PrivateZone) continue;
        const zoneId = cleanZoneId(z.Id);
        const rrRes = await r53.send(new ListResourceRecordSetsCommand({ HostedZoneId: zoneId })).catch(() => null);
        const records = (rrRes?.ResourceRecordSets ?? [])
          .filter((r) => r.Name && r.Type && !isDefaultApexRecord(r.Name, r.Type, z.Name!) && !r.AliasTarget)
          .map((r) => ({
            name: r.Name!,
            type: r.Type!,
            ttl: r.TTL ?? 300,
            values: (r.ResourceRecords ?? []).map((x) => x.Value ?? "").filter(Boolean),
          }));
        zones.push({ name: z.Name, comment: z.Config?.Comment || undefined, records });
      }
      data.hostedZones = zones;
      counts.hostedZones = zones.length;
    } catch {
      counts.hostedZones = 0;
    }
  }

  const bundle: SnapshotBundle = {
    format: "port9297-snapshot",
    version: 1,
    name: input.name.trim() || `Snapshot ${new Date().toISOString().slice(0, 16)}`,
    description: input.description?.trim() || undefined,
    createdAt: new Date().toISOString(),
    sourceRegion: t.region,
    counts,
    data,
  };

  if (input.saveToDisk !== false) {
    const summary = saveSnapshotBundle(bundle);
    return { summary, bundle };
  }
  const serialized = JSON.stringify(bundle);
  return { summary: toSummary("unsaved", bundle, Buffer.byteLength(serialized, "utf8")), bundle };
}

// ---------- Import / Replay Snapshot ----------

export async function importSnapshot(
  t: Target,
  bundle: SnapshotBundle,
  sections?: SnapshotSection[],
): Promise<SnapshotImportReport> {
  const err = validateSnapshotBundle(bundle);
  if (err) throw new HttpError(400, "ValidationException", err);

  const wanted = new Set<SnapshotSection>(sections?.length ? sections : SNAPSHOT_SECTIONS);
  const perSection: SnapshotImportReport["perSection"] = [];
  const errors: string[] = [];

  const track = (section: string) => {
    const entry = { section, created: 0, skipped: 0, errors: 0 };
    perSection.push(entry);
    return entry;
  };

  const isAlreadyExists = (e: unknown) => {
    const name = (e as { name?: string })?.name ?? "";
    const msg = (e as { message?: string })?.message ?? "";
    return /AlreadyExists|ResourceInUse|BucketAlreadyOwnedByYou|EntityAlreadyExists|QueueNameExists/i.test(
      `${name} ${msg}`,
    );
  };

  // 1. IAM Roles
  if (wanted.has("iam") && bundle.data.iamRoles?.length) {
    const st = track("IAM roles");
    const iam = await getClient("iam", t.port, t.region);
    for (const r of bundle.data.iamRoles) {
      try {
        await iam.send(
          new CreateRoleCommand({
            RoleName: r.name,
            Description: r.description,
            AssumeRolePolicyDocument: r.assumeRolePolicyDocument,
          }),
        );
        st.created++;
      } catch (e) {
        if (isAlreadyExists(e)) st.skipped++;
        else {
          st.errors++;
          errors.push(`IAM role ${r.name}: ${(e as Error).message}`);
        }
      }
      for (const pol of r.inlinePolicies) {
        await iam
          .send(new PutRolePolicyCommand({ RoleName: r.name, PolicyName: pol.name, PolicyDocument: pol.document }))
          .catch(() => {});
      }
    }
  }

  // 2. S3 Buckets & Objects
  if (wanted.has("s3") && bundle.data.s3Buckets?.length) {
    const st = track("S3 buckets & objects");
    const s3 = await getClient("s3", t.port, t.region);
    for (const b of bundle.data.s3Buckets) {
      try {
        await s3.send(new CreateBucketCommand({ Bucket: b.name }));
        st.created++;
      } catch (e) {
        if (isAlreadyExists(e)) st.skipped++;
        else {
          st.errors++;
          errors.push(`S3 bucket ${b.name}: ${(e as Error).message}`);
          continue;
        }
      }
      if (b.versioning === "Enabled") {
        await s3
          .send(new PutBucketVersioningCommand({ Bucket: b.name, VersioningConfiguration: { Status: "Enabled" } }))
          .catch(() => {});
      }
      for (const obj of b.objects) {
        try {
          await s3.send(
            new PutObjectCommand({
              Bucket: b.name,
              Key: obj.key,
              ContentType: obj.contentType,
              Body: Buffer.from(obj.bodyBase64, "base64"),
            }),
          );
          st.created++;
        } catch (e) {
          st.errors++;
          errors.push(`S3 object ${b.name}/${obj.key}: ${(e as Error).message}`);
        }
      }
    }
  }

  // 3. DynamoDB Tables & Items
  if (wanted.has("dynamodb") && bundle.data.dynamoTables?.length) {
    const st = track("DynamoDB tables & items");
    const ddb = await getClient("dynamodb", t.port, t.region);
    for (const tbl of bundle.data.dynamoTables) {
      try {
        await ddb.send(
          new CreateTableCommand({
            TableName: tbl.name,
            AttributeDefinitions: tbl.attributeDefinitions as AttributeDefinition[],
            KeySchema: tbl.keySchema as KeySchemaElement[],
            BillingMode: tbl.billingMode,
            ...(tbl.billingMode === "PROVISIONED"
              ? { ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 5 } }
              : {}),
          }),
        );
        st.created++;
        const deadline = Date.now() + 8_000;
        while (Date.now() < deadline) {
          const d = await ddb.send(new DescribeTableCommand({ TableName: tbl.name })).catch(() => null);
          if (d?.Table?.TableStatus === "ACTIVE") break;
          await new Promise((r) => setTimeout(r, 150));
        }
      } catch (e) {
        if (isAlreadyExists(e)) st.skipped++;
        else {
          st.errors++;
          errors.push(`DynamoDB table ${tbl.name}: ${(e as Error).message}`);
          continue;
        }
      }
      for (const item of tbl.items) {
        try {
          await ddb.send(new PutItemCommand({ TableName: tbl.name, Item: item as Record<string, AttributeValue> }));
          st.created++;
        } catch (e) {
          st.errors++;
          errors.push(`DynamoDB item in ${tbl.name}: ${(e as Error).message}`);
        }
      }
    }
  }

  // 4. SSM Parameters
  if (wanted.has("ssm") && bundle.data.ssmParameters?.length) {
    const st = track("SSM parameters");
    const ssm = await getClient("ssm", t.port, t.region);
    for (const p of bundle.data.ssmParameters) {
      try {
        await ssm.send(
          new PutParameterCommand({
            Name: p.name,
            Type: p.type,
            Value: p.value,
            Description: p.description,
            Overwrite: true,
          }),
        );
        st.created++;
      } catch (e) {
        st.errors++;
        errors.push(`SSM parameter ${p.name}: ${(e as Error).message}`);
      }
    }
  }

  // 5. Secrets Manager
  if (wanted.has("secrets") && bundle.data.secrets?.length) {
    const st = track("Secrets Manager");
    const sm = await getClient("secretsmanager", t.port, t.region);
    for (const s of bundle.data.secrets) {
      try {
        await sm.send(
          new CreateSecretCommand({
            Name: s.name,
            Description: s.description,
            ...(s.secretString !== undefined ? { SecretString: s.secretString } : {}),
            ...(s.secretBinaryBase64 ? { SecretBinary: Buffer.from(s.secretBinaryBase64, "base64") } : {}),
          }),
        );
        st.created++;
      } catch (e) {
        if (isAlreadyExists(e)) st.skipped++;
        else {
          st.errors++;
          errors.push(`Secret ${s.name}: ${(e as Error).message}`);
        }
      }
    }
  }

  // 6. SQS Queues
  if (wanted.has("sqs") && bundle.data.sqsQueues?.length) {
    const st = track("SQS queues");
    const sqs = await getClient("sqs", t.port, t.region);
    for (const q of bundle.data.sqsQueues) {
      try {
        await sqs.send(new CreateQueueCommand({ QueueName: q.name, Attributes: q.attributes }));
        st.created++;
      } catch (e) {
        if (isAlreadyExists(e)) st.skipped++;
        else {
          st.errors++;
          errors.push(`SQS queue ${q.name}: ${(e as Error).message}`);
        }
      }
    }
  }

  // 7. SNS Topics
  if (wanted.has("sns") && bundle.data.snsTopics?.length) {
    const st = track("SNS topics");
    const sns = await getClient("sns", t.port, t.region);
    for (const tp of bundle.data.snsTopics) {
      try {
        await sns.send(
          new CreateTopicCommand({
            Name: tp.name,
            ...(tp.displayName ? { Attributes: { DisplayName: tp.displayName } } : {}),
          }),
        );
        st.created++;
      } catch (e) {
        if (isAlreadyExists(e)) st.skipped++;
        else {
          st.errors++;
          errors.push(`SNS topic ${tp.name}: ${(e as Error).message}`);
        }
      }
    }
  }

  // 8. Lambda Functions
  if (wanted.has("lambda") && bundle.data.lambdaFunctions?.length) {
    const st = track("Lambda functions");
    const lambda = await getClient("lambda", t.port, t.region);
    for (const fn of bundle.data.lambdaFunctions) {
      try {
        await lambda.send(
          new CreateFunctionCommand({
            FunctionName: fn.name,
            Runtime: fn.runtime as Runtime,
            Handler: fn.handler,
            Role: fn.role,
            Description: fn.description,
            Timeout: fn.timeout,
            MemorySize: fn.memorySize,
            ...(fn.environment ? { Environment: { Variables: fn.environment } } : {}),
            Code: { ZipFile: Buffer.from(fn.zipBase64, "base64") },
          }),
        );
        st.created++;
        const deadline = Date.now() + 8_000;
        while (Date.now() < deadline) {
          const got = await lambda.send(new GetFunctionCommand({ FunctionName: fn.name })).catch(() => null);
          if (got?.Configuration?.State === "Active") break;
          await new Promise((r) => setTimeout(r, 150));
        }
      } catch (e) {
        if (isAlreadyExists(e)) st.skipped++;
        else {
          st.errors++;
          errors.push(`Lambda ${fn.name}: ${(e as Error).message}`);
        }
      }
    }
  }

  // 9. EventBridge Buses & Rules
  if (wanted.has("events") && (bundle.data.eventBuses?.length || bundle.data.eventRules?.length)) {
    const st = track("EventBridge buses & rules");
    const eb = await getClient("events", t.port, t.region);
    for (const b of bundle.data.eventBuses ?? []) {
      try {
        await eb.send(new CreateEventBusCommand({ Name: b.name }));
        st.created++;
      } catch (e) {
        if (isAlreadyExists(e)) st.skipped++;
        else {
          st.errors++;
          errors.push(`EventBus ${b.name}: ${(e as Error).message}`);
        }
      }
    }
    for (const r of bundle.data.eventRules ?? []) {
      try {
        await eb.send(
          new PutRuleCommand({
            EventBusName: r.bus,
            Name: r.name,
            Description: r.description,
            State: r.state,
            ...(r.eventPattern ? { EventPattern: r.eventPattern } : {}),
            ...(r.scheduleExpression ? { ScheduleExpression: r.scheduleExpression } : {}),
          }),
        );
        if (r.targets.length > 0) {
          await eb.send(
            new PutTargetsCommand({
              EventBusName: r.bus,
              Rule: r.name,
              Targets: r.targets.map((x) => ({ Id: x.id, Arn: x.arn, RoleArn: x.roleArn, Input: x.input })),
            }),
          );
        }
        st.created++;
      } catch (e) {
        st.errors++;
        errors.push(`EventBridge rule ${r.name}: ${(e as Error).message}`);
      }
    }
  }

  // 10. Route 53 Hosted Zones & Records
  if (wanted.has("route53") && bundle.data.hostedZones?.length) {
    const st = track("Route 53 hosted zones");
    const r53 = await getClient("route53", t.port, t.region);
    for (const z of bundle.data.hostedZones) {
      try {
        const res = await r53.send(
          new CreateHostedZoneCommand({
            Name: z.name,
            CallerReference: `snap-${randomUUID()}`,
            ...(z.comment ? { HostedZoneConfig: { Comment: z.comment } } : {}),
          }),
        );
        const zoneId = cleanZoneId(res.HostedZone?.Id ?? "");
        if (zoneId && z.records.length > 0) {
          await r53.send(
            new ChangeResourceRecordSetsCommand({
              HostedZoneId: zoneId,
              ChangeBatch: {
                Changes: z.records.map((rec) => ({
                  Action: "UPSERT",
                  ResourceRecordSet: {
                    Name: rec.name,
                    Type: rec.type as RRType,
                    TTL: rec.ttl,
                    ResourceRecords: rec.values.map((Value) => ({ Value })),
                  },
                })),
              },
            }),
          );
        }
        st.created++;
      } catch (e) {
        st.errors++;
        errors.push(`Hosted zone ${z.name}: ${(e as Error).message}`);
      }
    }
  }

  return {
    created: perSection.reduce((a, s) => a + s.created, 0),
    skipped: perSection.reduce((a, s) => a + s.skipped, 0),
    errors,
    perSection,
  };
}

export async function resetAndRestore(
  t: Target,
  input: { snapshotId?: string; bundle?: SnapshotBundle },
): Promise<{ port: number; report: SnapshotImportReport | null }> {
  let targetBundle: SnapshotBundle | null = null;
  if (input.snapshotId) {
    targetBundle = getSavedSnapshot(input.snapshotId).bundle;
  } else if (input.bundle) {
    const err = validateSnapshotBundle(input.bundle);
    if (err) throw new HttpError(400, "ValidationException", err);
    targetBundle = input.bundle;
  }

  await resetEmulator(t.port);
  if (!targetBundle) return { port: t.port, report: null };
  const report = await importSnapshot(t, targetBundle);
  return { port: t.port, report };
}
