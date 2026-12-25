import "server-only";
import {
  AddTagsToResourceCommand,
  DeleteParametersCommand,
  DescribeParametersCommand,
  GetParameterCommand,
  GetParameterHistoryCommand,
  GetParametersByPathCommand,
  GetServiceSettingCommand,
  LabelParameterVersionCommand,
  ListTagsForResourceCommand,
  PutParameterCommand,
  RemoveTagsFromResourceCommand,
  ResetServiceSettingCommand,
  UnlabelParameterVersionCommand,
  UpdateServiceSettingCommand,
  type ParameterMetadata,
  type SSMClient,
} from "@aws-sdk/client-ssm";
import { getClient } from "@/server/aws/clients";
import type { Target } from "@/server/services/s3";
import {
  DEFAULT_TIER_SETTING,
  hasPolicies,
  policiesJson,
  THROUGHPUT_SETTING,
  type ParameterDetails,
  type ParameterForm,
  type ParameterStoreSettings,
  type ParameterSummary,
  type ParameterTier,
  type ParameterType,
  type ParameterVersion,
  type PublicParameter,
} from "@/lib/ssm";

const ssm = (t: Target): Promise<SSMClient> => getClient("ssm", t.port, t.region);
const iso = (d?: Date) => d?.toISOString();

function summary(p: ParameterMetadata): ParameterSummary {
  return {
    name: p.Name!,
    arn: p.ARN ?? "",
    type: (p.Type ?? "String") as ParameterType,
    tier: (p.Tier ?? "Standard") as ParameterTier,
    dataType: p.DataType ?? "text",
    description: p.Description ?? "",
    version: p.Version ?? 1,
    keyId: p.KeyId,
    lastModified: iso(p.LastModifiedDate),
    lastModifiedUser: p.LastModifiedUser,
    policies: (p.Policies ?? []).map((x) => ({ type: x.PolicyType ?? "", text: x.PolicyText ?? "", status: x.PolicyStatus ?? "" })),
  };
}

export async function listParameters(t: Target): Promise<ParameterSummary[]> {
  const client = await ssm(t);
  const out: ParameterSummary[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(new DescribeParametersCommand({ MaxResults: 50, NextToken: token }));
    out.push(...(page.Parameters ?? []).map(summary));
    token = page.NextToken;
  } while (token);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

async function metadata(client: SSMClient, name: string): Promise<ParameterMetadata | undefined> {
  const r = await client.send(new DescribeParametersCommand({ ParameterFilters: [{ Key: "Name", Option: "Equals", Values: [name] }] }));
  return r.Parameters?.[0];
}

export async function getParameter(t: Target, name: string, decrypt: boolean): Promise<ParameterDetails> {
  const client = await ssm(t);
  const [{ Parameter: p }, meta, tags] = await Promise.all([
    client.send(new GetParameterCommand({ Name: name, WithDecryption: decrypt })),
    metadata(client, name),
    client.send(new ListTagsForResourceCommand({ ResourceType: "Parameter", ResourceId: name })),
  ]);
  const base = meta ? summary(meta) : summary({ Name: name, ARN: p?.ARN, Type: p?.Type, DataType: p?.DataType, Version: p?.Version, LastModifiedDate: p?.LastModifiedDate });
  // A label points at one version; the history has the labels of each.
  const history = await versions(t, name, false);
  return {
    ...base,
    value: p?.Value ?? "",
    decrypted: decrypt || p?.Type !== "SecureString",
    labels: history.find((v) => v.version === base.version)?.labels ?? [],
    tags: (tags.TagList ?? []).map((x) => ({ key: x.Key!, value: x.Value ?? "" })),
  };
}

export async function versions(t: Target, name: string, decrypt: boolean): Promise<ParameterVersion[]> {
  const client = await ssm(t);
  const out: ParameterVersion[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(new GetParameterHistoryCommand({ Name: name, WithDecryption: decrypt, MaxResults: 50, NextToken: token }));
    for (const v of page.Parameters ?? []) {
      out.push({
        version: v.Version ?? 0,
        value: v.Value ?? "",
        labels: v.Labels ?? [],
        description: v.Description ?? "",
        type: v.Type ?? "",
        tier: v.Tier ?? "",
        dataType: v.DataType ?? "text",
        keyId: v.KeyId,
        lastModified: iso(v.LastModifiedDate),
        lastModifiedUser: v.LastModifiedUser,
        policies: (v.Policies ?? []).map((x) => x.PolicyType ?? ""),
      });
    }
    token = page.NextToken;
  } while (token);
  return out.sort((a, b) => b.version - a.version);
}

/**
 * Create parameter or Edit parameter (PutParameter with Overwrite). Tags are set only on create.
 * On edit, policies the parameter had are cleared with "[{}]" when the form has none.
 */
export async function putParameter(t: Target, f: ParameterForm, creating: boolean, hadPolicies: boolean) {
  const policies = hasPolicies(f.policies) ? policiesJson(f.policies) : !creating && hadPolicies ? "[{}]" : undefined;
  const r = await (await ssm(t)).send(
    new PutParameterCommand({
      Name: f.name,
      Description: f.description || (creating ? undefined : ""),
      Value: f.value,
      Type: creating ? f.type : undefined,
      Tier: f.tier,
      DataType: f.type === "String" ? f.dataType : undefined,
      KeyId: f.type === "SecureString" ? f.keyId.trim() : undefined,
      Overwrite: !creating,
      Policies: policies,
      Tags: creating && f.tags.length ? f.tags.map((x) => ({ Key: x.key, Value: x.value })) : undefined,
    }),
  );
  return { version: r.Version, tier: r.Tier };
}

export async function deleteParameters(t: Target, names: string[]) {
  const client = await ssm(t);
  const deleted: string[] = [];
  const invalid: string[] = [];
  for (let i = 0; i < names.length; i += 10) {
    const r = await client.send(new DeleteParametersCommand({ Names: names.slice(i, i + 10) }));
    deleted.push(...(r.DeletedParameters ?? []));
    invalid.push(...(r.InvalidParameters ?? []));
  }
  return { deleted, invalid };
}

/** Manage labels: moves the given labels onto the version and removes the ones taken off. */
export async function setLabels(t: Target, name: string, version: number, labels: string[]) {
  const client = await ssm(t);
  const current = (await versions(t, name, false)).find((v) => v.version === version)?.labels ?? [];
  const removed = current.filter((l) => !labels.includes(l));
  const added = labels.filter((l) => !current.includes(l));
  if (removed.length) await client.send(new UnlabelParameterVersionCommand({ Name: name, ParameterVersion: version, Labels: removed }));
  if (added.length) {
    const r = await client.send(new LabelParameterVersionCommand({ Name: name, ParameterVersion: version, Labels: added }));
    return { invalid: r.InvalidLabels ?? [] };
  }
  return { invalid: [] };
}

export async function setTags(t: Target, name: string, tags: { key: string; value: string }[]) {
  const client = await ssm(t);
  const current = (await client.send(new ListTagsForResourceCommand({ ResourceType: "Parameter", ResourceId: name }))).TagList ?? [];
  const keys = new Set(tags.map((x) => x.key));
  const removed = current.filter((x) => !keys.has(x.Key!)).map((x) => x.Key!);
  if (removed.length) await client.send(new RemoveTagsFromResourceCommand({ ResourceType: "Parameter", ResourceId: name, TagKeys: removed }));
  const changed = tags.filter((x) => current.find((c) => c.Key === x.key)?.Value !== x.value || !current.some((c) => c.Key === x.key));
  if (changed.length) await client.send(new AddTagsToResourceCommand({ ResourceType: "Parameter", ResourceId: name, Tags: changed.map((x) => ({ Key: x.key, Value: x.value })) }));
}

// ---------- Public parameters ----------

async function byPath(client: SSMClient, path: string): Promise<PublicParameter[]> {
  const out: PublicParameter[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(new GetParametersByPathCommand({ Path: path, Recursive: true, MaxResults: 10, NextToken: token }));
    for (const p of page.Parameters ?? []) out.push({ name: p.Name!, type: p.Type ?? "String", value: p.Value ?? "", version: p.Version ?? 1, lastModified: iso(p.LastModifiedDate) });
    token = page.NextToken;
  } while (token);
  return out;
}

/** The services with public parameters (/aws/service/<service>/...). They never change, so they're listed once per emulator and Region. */
const servicesCache = new Map<string, string[]>();
export async function publicServices(t: Target): Promise<string[]> {
  const key = `${t.port}/${t.region}`;
  const cached = servicesCache.get(key);
  if (cached) return cached;
  const all = await byPath(await ssm(t), "/aws/service");
  const services = [...new Set(all.map((p) => p.name.split("/")[3]).filter(Boolean))].sort();
  servicesCache.set(key, services);
  return services;
}

export async function publicParameters(t: Target, service: string): Promise<PublicParameter[]> {
  return (await byPath(await ssm(t), `/aws/service/${service}`)).sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- Settings ----------

export async function getSettings(t: Target): Promise<ParameterStoreSettings> {
  const client = await ssm(t);
  const [tier, throughput] = await Promise.all([
    client.send(new GetServiceSettingCommand({ SettingId: DEFAULT_TIER_SETTING })),
    client.send(new GetServiceSettingCommand({ SettingId: THROUGHPUT_SETTING })),
  ]);
  return {
    defaultTier: tier.ServiceSetting?.SettingValue ?? "Standard",
    defaultTierStatus: tier.ServiceSetting?.Status ?? "Default",
    highThroughput: throughput.ServiceSetting?.SettingValue === "true",
  };
}

export async function setDefaultTier(t: Target, tier: string) {
  const client = await ssm(t);
  if (tier === "Standard") await client.send(new ResetServiceSettingCommand({ SettingId: DEFAULT_TIER_SETTING }));
  else await client.send(new UpdateServiceSettingCommand({ SettingId: DEFAULT_TIER_SETTING, SettingValue: tier }));
}

export async function setThroughput(t: Target, high: boolean) {
  const client = await ssm(t);
  if (high) await client.send(new UpdateServiceSettingCommand({ SettingId: THROUGHPUT_SETTING, SettingValue: "true" }));
  else await client.send(new ResetServiceSettingCommand({ SettingId: THROUGHPUT_SETTING }));
}
