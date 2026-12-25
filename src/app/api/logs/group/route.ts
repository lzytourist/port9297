import { HttpError, readJson, route, targetOf } from "@/server/http";
import { fieldIndexesParam, logGroupParam, obj, retentionParam, tagsParam, transformerParam } from "@/server/routes/logs";
import {
  deleteDataProtectionPolicy,
  deleteTransformer,
  getDataProtectionPolicy,
  getFieldIndexes,
  getLogGroup,
  getTags,
  getTransformer,
  listAnomalyDetectors,
  listInsightRules,
  listMetricFilters,
  listSubscriptionFilters,
  logGroupFields,
  putDataProtectionPolicy,
  putTransformer,
  setDeletionProtection,
  setFieldIndexes,
  setRetention,
  setTags,
} from "@/server/services/logs";

/**
 * `?name=` gives the log group's summary; `&part=` one of its tabs: tags, metricFilters,
 * subscriptionFilters, dataProtection, fieldIndexes, transformer, anomalyDetectors,
 * insightRules or fields (for Logs Insights).
 */
export const GET = route(async (request) => {
  const t = targetOf(request);
  const params = new URL(request.url).searchParams;
  const name = logGroupParam(params.get("name"));
  switch (params.get("part")) {
    case null:
      return Response.json(await getLogGroup(t, name));
    case "tags":
      return Response.json({ tags: await getTags(t, name) });
    case "metricFilters":
      return Response.json({ filters: await listMetricFilters(t, name) });
    case "subscriptionFilters":
      return Response.json({ filters: await listSubscriptionFilters(t, name) });
    case "dataProtection":
      return Response.json(await getDataProtectionPolicy(t, name));
    case "fieldIndexes":
      return Response.json(await getFieldIndexes(t, name));
    case "transformer":
      return Response.json({ transformer: await getTransformer(t, name) });
    case "anomalyDetectors":
      return Response.json({ detectors: await listAnomalyDetectors(t, name) });
    case "insightRules":
      return Response.json({ rules: await listInsightRules(t, name) });
    case "fields":
      return Response.json({ fields: await logGroupFields(t, name) });
    default:
      throw new HttpError(400, "InvalidPart", "Unknown part.");
  }
});

/** Changes one setting. Body: `{ name, setting, value }`. */
export const PUT = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson(request));
  const name = logGroupParam(body.name);
  const value = body.value;
  switch (body.setting) {
    case "retention":
      await setRetention(t, name, retentionParam(value));
      break;
    case "deletionProtection":
      await setDeletionProtection(t, name, value === true);
      break;
    case "tags":
      await setTags(t, name, tagsParam(value));
      break;
    case "dataProtection":
      if (value === null) await deleteDataProtectionPolicy(t, name);
      else if (typeof value === "string" && value.length <= 30720) await putDataProtectionPolicy(t, name, value);
      else throw new HttpError(400, "InvalidParameterException", "The policy document is missing or too long.");
      break;
    case "fieldIndexes":
      await setFieldIndexes(t, name, fieldIndexesParam(value));
      break;
    case "transformer":
      if (value === null) await deleteTransformer(t, name);
      else await putTransformer(t, name, transformerParam(value));
      break;
    default:
      throw new HttpError(400, "InvalidSetting", "Unknown setting.");
  }
  return new Response(null, { status: 204 });
});
