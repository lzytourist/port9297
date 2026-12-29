import "server-only";
import { configRuleFormError, configSetupFormError } from "@/lib/aws-config";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj } from "@/server/routes/sqs";
import {
  deleteConfigRule,
  evaluateConfigRules,
  getConfigRule,
  getDiscoveredCounts,
  getRecorderSummary,
  getResourceConfig,
  listConfigRules,
  listDiscoveredResources,
  putConfigRule,
  runConfigQuery,
  setupConfigRecorder,
  toggleConfigRecorder,
} from "@/server/services/aws-config";
import { listFunctions } from "@/server/services/lambda";
import { listBuckets } from "@/server/services/s3";

const bad = (m: string) => new HttpError(400, "ValidationException", m);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const strs = (v: unknown) =>
  (Array.isArray(v) ? v : []).filter((s): s is string => typeof s === "string").map((s) => s.trim()).filter(Boolean);
const need = (v: string, label: string) => {
  if (!v) throw bad(`Specify ${label}.`);
  return v;
};
const check = (problem: string | null) => {
  if (problem) throw bad(problem);
};

export const configDashboardGET = route(async (request) => {
  const t = targetOf(request);
  const [recorder, discovered, rules, buckets] = await Promise.all([
    getRecorderSummary(t),
    getDiscoveredCounts(t),
    listConfigRules(t),
    listBuckets(t).catch(() => []),
  ]);
  return Response.json({
    recorder,
    totalResources: discovered.total,
    resourceCounts: discovered.counts,
    rulesSummary: {
      total: rules.length,
      compliant: rules.filter((r) => r.complianceType === "COMPLIANT").length,
      nonCompliant: rules.filter((r) => r.complianceType === "NON_COMPLIANT").length,
    },
    rules: rules.slice(0, 10),
    buckets: buckets.map((b) => ({ name: b.name })),
  });
});

export const configDashboardPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const s3BucketName = str(b.s3BucketName);
  check(configSetupFormError({ s3BucketName }));
  return Response.json(
    await setupConfigRecorder(t, {
      s3BucketName,
      createBucket: b.createBucket === true,
      allSupported: b.allSupported !== false,
      includeGlobal: b.includeGlobal !== false,
    }),
    { status: 201 },
  );
});

export const configDashboardPATCH = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  await toggleConfigRecorder(t, { name: str(b.name) || "default", recording: b.recording === true });
  return Response.json({ ok: true });
});

export const configResourcesGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const type = str(url.searchParams.get("type"));
  const id = str(url.searchParams.get("id"));
  if (type && id) {
    return Response.json(await getResourceConfig(t, type, id));
  }
  const discovered = await getDiscoveredCounts(t);
  const activeType = type || discovered.counts[0]?.resourceType || "";
  const resources = activeType ? await listDiscoveredResources(t, activeType) : [];
  return Response.json({
    total: discovered.total,
    counts: discovered.counts,
    selectedType: activeType,
    resources,
  });
});

export const configRulesGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  if (url.searchParams.get("options") === "1") {
    const fns = await listFunctions(t).catch(() => []);
    return Response.json({ functions: fns.map((f) => ({ name: f.name, arn: f.arn })) });
  }
  const name = str(url.searchParams.get("name"));
  if (name) return Response.json(await getConfigRule(t, name));
  return Response.json(await listConfigRules(t));
});

export const configRulesPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const name = str(b.name);
  const owner: "AWS" | "CUSTOM_LAMBDA" = b.owner === "CUSTOM_LAMBDA" ? "CUSTOM_LAMBDA" : "AWS";
  const sourceIdentifier = str(b.sourceIdentifier);
  const inputParameters = str(b.inputParameters) || undefined;
  check(configRuleFormError({ name, owner, sourceIdentifier, inputParameters }));
  await putConfigRule(t, {
    name,
    description: str(b.description) || undefined,
    owner,
    sourceIdentifier,
    scopeResourceTypes: strs(b.scopeResourceTypes),
    inputParameters,
  });
  return Response.json({ ok: true, name }, { status: 201 });
});

export const configRulesPATCH = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const names = strs(b.names);
  if (!names.length) throw bad("Specify at least one rule name to evaluate.");
  await evaluateConfigRules(t, names);
  return Response.json({ ok: true });
});

export const configRulesDELETE = route(async (request) => {
  const b = obj(await readJson<unknown>(request));
  await deleteConfigRule(targetOf(request), need(str(b.name), "a rule name"));
  return Response.json({ ok: true });
});

export const configQueryPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const expression = need(str(b.expression), "a SQL query expression");
  return Response.json(await runConfigQuery(t, expression));
});
