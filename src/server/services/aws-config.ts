import "server-only";
import {
  BatchGetResourceConfigCommand,
  DeleteConfigRuleCommand,
  DescribeComplianceByConfigRuleCommand,
  DescribeConfigRulesCommand,
  DescribeConfigurationRecorderStatusCommand,
  DescribeConfigurationRecordersCommand,
  DescribeDeliveryChannelsCommand,
  GetComplianceDetailsByConfigRuleCommand,
  GetDiscoveredResourceCountsCommand,
  GetResourceConfigHistoryCommand,
  ListDiscoveredResourcesCommand,
  PutConfigRuleCommand,
  PutConfigurationRecorderCommand,
  PutDeliveryChannelCommand,
  SelectResourceConfigCommand,
  StartConfigRulesEvaluationCommand,
  StartConfigurationRecorderCommand,
  StopConfigurationRecorderCommand,
  type Owner,
  type ResourceType,
} from "@aws-sdk/client-config-service";
import { CreateRoleCommand, GetRoleCommand } from "@aws-sdk/client-iam";
import { AddPermissionCommand } from "@aws-sdk/client-lambda";
import { CreateBucketCommand, GetBucketPolicyCommand, PutBucketPolicyCommand } from "@aws-sdk/client-s3";
import {
  buildConfigBucketPolicyStatements,
  type ComplianceEvaluationItem,
  type ConfigRecorderStatusItem,
  type ConfigRuleDetails,
  type ConfigRuleItem,
  type ConfigSqlResult,
  type DiscoveredResourceCountItem,
  type DiscoveredResourceItem,
  type ResourceConfigDetail,
} from "@/lib/aws-config";
import { consoleHrefForResource } from "@/lib/cloudformation";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";

type Target = { port: number; region: string };
const cfg = (t: Target) => getClient("config", t.port, t.region);
const iso = (d?: Date) => (d ? d.toISOString() : undefined);

const CONFIG_ROLE_NAME = "aws-config-role";
const CONFIG_TRUST_POLICY = JSON.stringify({
  Version: "2012-10-17",
  Statement: [
    {
      Effect: "Allow",
      Principal: { Service: "config.amazonaws.com" },
      Action: "sts:AssumeRole",
    },
  ],
});

async function ensureConfigRole(t: Target): Promise<string> {
  const iam = await getClient("iam", t.port, t.region);
  const existing = await iam.send(new GetRoleCommand({ RoleName: CONFIG_ROLE_NAME })).catch(() => null);
  if (existing?.Role?.Arn) return existing.Role.Arn;
  const created = await iam.send(
    new CreateRoleCommand({
      RoleName: CONFIG_ROLE_NAME,
      AssumeRolePolicyDocument: CONFIG_TRUST_POLICY,
      Description: "IAM service role for AWS Config recorder",
    }),
  );
  return created.Role?.Arn ?? "";
}

async function applyConfigBucketPolicy(t: Target, bucketName: string, createIfMissing = false) {
  const s3 = await getClient("s3", t.port, t.region);
  if (createIfMissing) {
    await s3.send(new CreateBucketCommand({ Bucket: bucketName })).catch((err: { name?: string }) => {
      if (err.name !== "BucketAlreadyOwnedByYou" && err.name !== "BucketAlreadyExists") throw err;
    });
  }

  const needed = buildConfigBucketPolicyStatements(bucketName);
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

// ---------- Recorder & Delivery Channel ----------

export async function getRecorderSummary(t: Target): Promise<ConfigRecorderStatusItem> {
  const client = await cfg(t);
  const [recRes, statusRes, chanRes] = await Promise.all([
    client.send(new DescribeConfigurationRecordersCommand({})).catch(() => null),
    client.send(new DescribeConfigurationRecorderStatusCommand({})).catch(() => null),
    client.send(new DescribeDeliveryChannelsCommand({})).catch(() => null),
  ]);

  const rec = recRes?.ConfigurationRecorders?.[0];
  const st = statusRes?.ConfigurationRecordersStatus?.[0];
  const ch = chanRes?.DeliveryChannels?.[0];

  return {
    configured: Boolean(rec && ch),
    recorderName: rec?.name ?? "default",
    roleArn: rec?.roleARN,
    s3BucketName: ch?.s3BucketName,
    deliveryChannelName: ch?.name,
    allSupported: rec?.recordingGroup?.allSupported !== false,
    includeGlobalResourceTypes: rec?.recordingGroup?.includeGlobalResourceTypes !== false,
    recording: Boolean(st?.recording),
    lastStatus: st?.lastStatus,
    lastStartTime: iso(st?.lastStartTime),
    lastStopTime: iso(st?.lastStopTime),
  };
}

export async function setupConfigRecorder(
  t: Target,
  input: { s3BucketName: string; createBucket?: boolean; allSupported?: boolean; includeGlobal?: boolean },
): Promise<ConfigRecorderStatusItem> {
  const client = await cfg(t);
  const bucket = input.s3BucketName.trim();
  const [roleArn] = await Promise.all([
    ensureConfigRole(t),
    applyConfigBucketPolicy(t, bucket, Boolean(input.createBucket)),
  ]);

  await client.send(
    new PutConfigurationRecorderCommand({
      ConfigurationRecorder: {
        name: "default",
        roleARN: roleArn,
        recordingGroup: {
          allSupported: input.allSupported !== false,
          includeGlobalResourceTypes: input.includeGlobal !== false,
        },
      },
    }),
  );
  await client.send(
    new PutDeliveryChannelCommand({
      DeliveryChannel: {
        name: "default",
        s3BucketName: bucket,
      },
    }),
  );
  await client.send(new StartConfigurationRecorderCommand({ ConfigurationRecorderName: "default" }));
  return getRecorderSummary(t);
}

export async function toggleConfigRecorder(t: Target, input: { name?: string; recording: boolean }) {
  const client = await cfg(t);
  const name = input.name?.trim() || "default";
  if (input.recording) {
    await client.send(new StartConfigurationRecorderCommand({ ConfigurationRecorderName: name }));
  } else {
    await client.send(new StopConfigurationRecorderCommand({ ConfigurationRecorderName: name }));
  }
}

// ---------- Resource Inventory ----------

export async function getDiscoveredCounts(
  t: Target,
): Promise<{ total: number; counts: DiscoveredResourceCountItem[] }> {
  const res = await (await cfg(t)).send(new GetDiscoveredResourceCountsCommand({})).catch(() => null);
  const counts = (res?.resourceCounts ?? [])
    .filter((c) => Boolean(c.resourceType))
    .map((c) => ({ resourceType: c.resourceType!, count: c.count ?? 0 }))
    .sort((a, b) => b.count - a.count || a.resourceType.localeCompare(b.resourceType));
  return { total: res?.totalDiscoveredResources ?? counts.reduce((acc, c) => acc + c.count, 0), counts };
}

export async function listDiscoveredResources(t: Target, resourceType: string): Promise<DiscoveredResourceItem[]> {
  const res = await (await cfg(t))
    .send(new ListDiscoveredResourcesCommand({ resourceType: resourceType as ResourceType, limit: 100 }))
    .catch(() => null);
  return (res?.resourceIdentifiers ?? []).map((r) => {
    const rt = r.resourceType ?? resourceType;
    const rid = r.resourceId ?? "";
    return {
      resourceType: rt,
      resourceId: rid,
      resourceName: r.resourceName || rid,
      consoleHref: consoleHrefForResource(rt, rid),
    };
  });
}

export async function getResourceConfig(
  t: Target,
  resourceType: string,
  resourceId: string,
): Promise<ResourceConfigDetail> {
  const client = await cfg(t);
  const [batchRes, histRes] = await Promise.all([
    client
      .send(
        new BatchGetResourceConfigCommand({
          resourceKeys: [{ resourceType: resourceType as ResourceType, resourceId }],
        }),
      )
      .catch(() => null),
    client
      .send(
        new GetResourceConfigHistoryCommand({
          resourceType: resourceType as ResourceType,
          resourceId,
          limit: 10,
        }),
      )
      .catch(() => null),
  ]);

  const item = batchRes?.baseConfigurationItems?.[0] ?? histRes?.configurationItems?.[0];
  if (!item) {
    throw new HttpError(404, "ResourceNotDiscoveredException", `Resource ${resourceType} '${resourceId}' not found.`);
  }

  let prettyConfig = item.configuration ?? "{}";
  try {
    prettyConfig = JSON.stringify(JSON.parse(prettyConfig), null, 2);
  } catch {
    // keep raw string
  }

  const supp: Record<string, string> = {};
  for (const [k, v] of Object.entries(item.supplementaryConfiguration ?? {})) {
    try {
      supp[k] = JSON.stringify(JSON.parse(v), null, 2);
    } catch {
      supp[k] = v;
    }
  }

  return {
    resourceType: item.resourceType ?? resourceType,
    resourceId: item.resourceId ?? resourceId,
    resourceName: item.resourceName,
    arn: item.arn,
    awsRegion: item.awsRegion,
    status: item.configurationItemStatus,
    captureTime: iso(item.configurationItemCaptureTime),
    configuration: prettyConfig,
    supplementaryConfiguration: supp,
    history: (histRes?.configurationItems ?? []).map((h) => ({
      captureTime: iso(h.configurationItemCaptureTime),
      status: h.configurationItemStatus,
      configurationStateId: h.configurationStateId,
      configuration: h.configuration,
    })),
    consoleHref: consoleHrefForResource(item.resourceType ?? resourceType, item.resourceId ?? resourceId),
  };
}

// ---------- Rules & Compliance ----------

export async function countConfigRules(t: Target): Promise<number> {
  const res = await (await cfg(t)).send(new DescribeConfigRulesCommand({})).catch(() => null);
  return res?.ConfigRules?.length ?? 0;
}

export async function listConfigRules(t: Target): Promise<ConfigRuleItem[]> {
  const client = await cfg(t);
  const [rulesRes, compRes] = await Promise.all([
    client.send(new DescribeConfigRulesCommand({})).catch(() => null),
    client.send(new DescribeComplianceByConfigRuleCommand({})).catch(() => null),
  ]);

  const compByName = new Map(
    (compRes?.ComplianceByConfigRules ?? []).map((c) => [c.ConfigRuleName ?? "", c.Compliance]),
  );

  return (rulesRes?.ConfigRules ?? [])
    .map((r) => {
      const name = r.ConfigRuleName ?? "";
      const comp = compByName.get(name);
      return {
        name,
        arn: r.ConfigRuleArn ?? "",
        description: r.Description ?? "",
        owner: r.Source?.Owner ?? "AWS",
        sourceIdentifier: r.Source?.SourceIdentifier ?? "",
        scopeResourceTypes: r.Scope?.ComplianceResourceTypes ?? [],
        inputParameters: r.InputParameters,
        state: r.ConfigRuleState ?? "ACTIVE",
        complianceType: comp?.ComplianceType ?? "INSUFFICIENT_DATA",
        nonCompliantCount:
          comp?.ComplianceType === "NON_COMPLIANT" ? (comp.ComplianceContributorCount?.CappedCount ?? 1) : 0,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getConfigRule(t: Target, name: string): Promise<ConfigRuleDetails> {
  const client = await cfg(t);
  const [rulesRes, compRes, detailsRes] = await Promise.all([
    client.send(new DescribeConfigRulesCommand({ ConfigRuleNames: [name] })).catch(() => null),
    client.send(new DescribeComplianceByConfigRuleCommand({ ConfigRuleNames: [name] })).catch(() => null),
    client.send(new GetComplianceDetailsByConfigRuleCommand({ ConfigRuleName: name, Limit: 100 })).catch(() => null),
  ]);

  const r = rulesRes?.ConfigRules?.[0];
  if (!r) throw new HttpError(404, "NoSuchConfigRuleException", `Config rule '${name}' not found.`);
  const comp = compRes?.ComplianceByConfigRules?.[0]?.Compliance;

  const evaluations: ComplianceEvaluationItem[] = (detailsRes?.EvaluationResults ?? []).map((ev) => {
    const q = ev.EvaluationResultIdentifier?.EvaluationResultQualifier;
    const rt = q?.ResourceType ?? "";
    const rid = q?.ResourceId ?? "";
    return {
      resourceType: rt,
      resourceId: rid,
      complianceType: ev.ComplianceType ?? "INSUFFICIENT_DATA",
      annotation: ev.Annotation,
      resultRecordedTime: iso(ev.ResultRecordedTime),
      orderingTimestamp: iso(ev.EvaluationResultIdentifier?.OrderingTimestamp),
      consoleHref: rt ? consoleHrefForResource(rt, rid) : null,
    };
  });

  return {
    name: r.ConfigRuleName ?? name,
    arn: r.ConfigRuleArn ?? "",
    description: r.Description ?? "",
    owner: r.Source?.Owner ?? "AWS",
    sourceIdentifier: r.Source?.SourceIdentifier ?? "",
    scopeResourceTypes: r.Scope?.ComplianceResourceTypes ?? [],
    inputParameters: r.InputParameters,
    state: r.ConfigRuleState ?? "ACTIVE",
    complianceType: comp?.ComplianceType ?? "INSUFFICIENT_DATA",
    nonCompliantCount: evaluations.filter((e) => e.complianceType === "NON_COMPLIANT").length,
    evaluations,
  };
}

export async function putConfigRule(
  t: Target,
  input: {
    name: string;
    description?: string;
    owner: "AWS" | "CUSTOM_LAMBDA";
    sourceIdentifier: string;
    scopeResourceTypes: string[];
    inputParameters?: string;
  },
) {
  const client = await cfg(t);

  if (input.owner === "CUSTOM_LAMBDA") {
    const lambda = await getClient("lambda", t.port, t.region);
    await lambda
      .send(
        new AddPermissionCommand({
          FunctionName: input.sourceIdentifier,
          StatementId: `config-${input.name.replace(/[^a-zA-Z0-9-_]/g, "").slice(0, 48)}`,
          Action: "lambda:InvokeFunction",
          Principal: "config.amazonaws.com",
        }),
      )
      .catch(() => undefined);
  }

  await client.send(
    new PutConfigRuleCommand({
      ConfigRule: {
        ConfigRuleName: input.name.trim(),
        ...(input.description?.trim() ? { Description: input.description.trim() } : {}),
        ...(input.scopeResourceTypes.length
          ? { Scope: { ComplianceResourceTypes: input.scopeResourceTypes } }
          : {}),
        ...(input.inputParameters?.trim() ? { InputParameters: input.inputParameters.trim() } : {}),
        Source: {
          Owner: input.owner as Owner,
          SourceIdentifier: input.sourceIdentifier.trim(),
          ...(input.owner === "CUSTOM_LAMBDA"
            ? {
                SourceDetails: [
                  {
                    EventSource: "aws.config",
                    MessageType: "ConfigurationItemChangeNotification",
                  },
                ],
              }
            : {}),
        },
      },
    }),
  );

  await client.send(new StartConfigRulesEvaluationCommand({ ConfigRuleNames: [input.name.trim()] })).catch(() => undefined);
}

export async function evaluateConfigRules(t: Target, names: string[]) {
  await (await cfg(t)).send(new StartConfigRulesEvaluationCommand({ ConfigRuleNames: names }));
}

export async function deleteConfigRule(t: Target, name: string) {
  await (await cfg(t)).send(new DeleteConfigRuleCommand({ ConfigRuleName: name }));
}

// ---------- Advanced Queries (SelectResourceConfig) ----------

export async function runConfigQuery(t: Target, expression: string): Promise<ConfigSqlResult> {
  const res = await (await cfg(t)).send(new SelectResourceConfigCommand({ Expression: expression.trim(), Limit: 100 }));
  const rawResults = res.Results ?? [];
  const rows: Record<string, unknown>[] = rawResults.map((raw) => {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return { value: raw };
    }
  });
  const colSet = new Set<string>((res.QueryInfo?.SelectFields ?? []).map((f) => f.Name ?? "").filter(Boolean));
  for (const row of rows) {
    for (const k of Object.keys(row)) colSet.add(k);
  }
  return { columns: [...colSet], rows, rawResults };
}
