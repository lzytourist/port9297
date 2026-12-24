import { HttpError, readJson, route, targetOf } from "@/server/http";
import {
  capacitySettingParam,
  createIndexParam,
  encryptionParam,
  kinesisParam,
  obj,
  pitrParam,
  policyParam,
  str,
  streamParam,
  tableClassParam,
  tagsParam,
  ttlParam,
} from "@/server/routes/dynamodb";
import {
  createIndex,
  createStreamTrigger,
  deleteIndex,
  deleteStreamTrigger,
  describeTable,
  getSettings,
  setCapacity,
  setContributorInsights,
  setDeletionProtection,
  setEncryption,
  setKinesis,
  setPitr,
  setPolicy,
  setReplica,
  setStream,
  setTableClass,
  setTags,
  setTtl,
  tableParam,
} from "@/server/services/dynamodb";
import { REGIONS } from "@/lib/regions";

type Context = RouteContext<"/api/dynamodb/tables/[table]/settings">;

export const GET = route(async (request, { params }: Context) => {
  const target = targetOf(request);
  const table = await describeTable(target, tableParam((await params).table));
  return Response.json(await getSettings(target, table));
});

/** Changes one setting. Body: `{ setting, value }`. */
export const PUT = route(async (request, { params }: Context) => {
  const target = targetOf(request);
  const name = tableParam((await params).table);
  const { setting, value } = await readJson<{ setting?: string; value?: unknown }>(request);
  const v = obj(value) ?? {};
  switch (setting) {
    case "capacity":
      await setCapacity(target, name, capacitySettingParam(value));
      break;
    case "ttl":
      await setTtl(target, name, ttlParam(value));
      break;
    case "pitr":
      await setPitr(target, name, pitrParam(value));
      break;
    case "stream":
      await setStream(target, name, streamParam(value));
      break;
    case "deletionProtection":
      await setDeletionProtection(target, name, value === true);
      break;
    case "tableClass":
      await setTableClass(target, name, tableClassParam(value));
      break;
    case "encryption":
      await setEncryption(target, name, encryptionParam(value));
      break;
    case "tags":
      await setTags(target, (await describeTable(target, name)).arn, tagsParam(value));
      break;
    case "contributorInsights": {
      if (!Array.isArray(value)) throw new HttpError(400, "InvalidParameter", "Send a list of settings.");
      await setContributorInsights(
        target,
        name,
        value.map((x) => ({ index: str(obj(x)?.index) || null, enabled: obj(x)?.enabled === true })),
      );
      break;
    }
    case "kinesis":
      await setKinesis(target, name, kinesisParam(value));
      break;
    case "policy":
      await setPolicy(target, (await describeTable(target, name)).arn, policyParam(value));
      break;
    case "createIndex":
      await createIndex(target, name, createIndexParam(value));
      break;
    case "deleteIndex":
      await deleteIndex(target, name, str(value));
      break;
    case "replica": {
      const region = str(v.region);
      if (!REGIONS.some((r) => r.id === region)) throw new HttpError(400, "InvalidRegion", "Choose a Region.");
      if (region === target.region) throw new HttpError(400, "InvalidRegion", "A replica must be in another Region.");
      await setReplica(target, name, region, v.action === "Delete" ? "Delete" : "Create");
      break;
    }
    case "trigger": {
      const table = await describeTable(target, name);
      if (!table.stream.arn) throw new HttpError(400, "StreamDisabled", "Turn on the DynamoDB stream first.");
      const batch = Number(v.batchSize ?? 100);
      if (!Number.isInteger(batch) || batch < 1 || batch > 10000) throw new HttpError(400, "InvalidBatchSize", "Batch size must be from 1 to 10000.");
      if (!str(v.functionName)) throw new HttpError(400, "InvalidFunction", "Choose a Lambda function.");
      await createStreamTrigger(target, table.stream.arn, str(v.functionName), batch);
      break;
    }
    case "deleteTrigger":
      await deleteStreamTrigger(target, str(value));
      break;
    default:
      throw new HttpError(400, "UnknownSetting", `Unknown setting "${setting}".`);
  }
  return new Response(null, { status: 204 });
});
