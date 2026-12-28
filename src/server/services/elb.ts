import "server-only";
import http from "node:http";
import { GetMetricDataCommand, type MetricDataQuery } from "@aws-sdk/client-cloudwatch";
import {
  AddTagsCommand,
  CreateListenerCommand,
  CreateLoadBalancerCommand,
  CreateRuleCommand,
  CreateTargetGroupCommand,
  DeleteListenerCommand,
  DeleteLoadBalancerCommand,
  DeleteRuleCommand,
  DeleteTargetGroupCommand,
  DeregisterTargetsCommand,
  DescribeListenersCommand,
  DescribeLoadBalancerAttributesCommand,
  DescribeLoadBalancersCommand,
  DescribeRulesCommand,
  DescribeTagsCommand,
  DescribeTargetGroupsCommand,
  DescribeTargetHealthCommand,
  ModifyListenerCommand,
  ModifyLoadBalancerAttributesCommand,
  ModifyRuleCommand,
  ModifyTargetGroupCommand,
  RegisterTargetsCommand,
  RemoveTagsCommand,
  SetSecurityGroupsCommand,
  SetSubnetsCommand,
  type Action,
  type ElasticLoadBalancingV2Client,
  type Listener,
  type LoadBalancer,
  type ProtocolEnum,
  type Rule,
  type RuleCondition,
  type Tag,
  type TargetGroup,
} from "@aws-sdk/client-elastic-load-balancing-v2";
import { AddPermissionCommand } from "@aws-sdk/client-lambda";
import {
  lbDimensionFromArn,
  type AlbTestResult,
  type LbScheme,
  type LbType,
  type ListenerActionConfig,
  type ListenerRuleCondition,
  type ListenerRuleSummary,
  type ListenerSummary,
  type LoadBalancerDetails,
  type LoadBalancerSummary,
  type RegisteredTarget,
  type RuleConditionField,
  type TagPair,
  type TargetGroupDetails,
  type TargetGroupSummary,
  type TargetType,
  type TgProtocol,
} from "@/lib/elb-asg";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { MetricSeries } from "@/server/services/dynamodb-extras";
import type { Target } from "@/server/services/s3";

const elbv2 = (t: Target): Promise<ElasticLoadBalancingV2Client> => getClient("elbv2", t.port, t.region);
const iso = (d?: Date) => d?.toISOString();
const sdkTags = (tags: TagPair[]): Tag[] => tags.map((x) => ({ Key: x.key, Value: x.value }));

async function pages<T>(fetch: (marker?: string) => Promise<{ items?: T[]; next?: string }>): Promise<T[]> {
  const out: T[] = [];
  let marker: string | undefined;
  do {
    const page = await fetch(marker);
    out.push(...(page.items ?? []));
    marker = page.next;
  } while (marker);
  return out;
}

function parseAction(actions?: Action[]): ListenerActionConfig {
  const a = actions?.[0];
  if (a?.Type === "fixed-response" && a.FixedResponseConfig) {
    return {
      type: "fixed-response",
      statusCode: a.FixedResponseConfig.StatusCode ?? "200",
      contentType: a.FixedResponseConfig.ContentType ?? "text/plain",
      messageBody: a.FixedResponseConfig.MessageBody ?? "",
    };
  }
  if (a?.Type === "redirect" && a.RedirectConfig) {
    return {
      type: "redirect",
      protocol: a.RedirectConfig.Protocol ?? "HTTPS",
      port: a.RedirectConfig.Port ?? "443",
      host: a.RedirectConfig.Host ?? "#{host}",
      path: a.RedirectConfig.Path ?? "/#{path}",
      query: a.RedirectConfig.Query ?? "#{query}",
      statusCode: a.RedirectConfig.StatusCode === "HTTP_302" ? "HTTP_302" : "HTTP_301",
    };
  }
  return {
    type: "forward",
    targetGroupArn: a?.TargetGroupArn ?? a?.ForwardConfig?.TargetGroups?.[0]?.TargetGroupArn ?? "",
  };
}

function toSdkAction(a: ListenerActionConfig): Action {
  if (a.type === "fixed-response") {
    return {
      Type: "fixed-response",
      FixedResponseConfig: {
        StatusCode: a.statusCode || "200",
        ContentType: a.contentType || "text/plain",
        MessageBody: a.messageBody,
      },
    };
  }
  if (a.type === "redirect") {
    return {
      Type: "redirect",
      RedirectConfig: {
        Protocol: a.protocol || "HTTPS",
        Port: a.port || "443",
        Host: a.host || "#{host}",
        Path: a.path || "/#{path}",
        Query: a.query || "#{query}",
        StatusCode: a.statusCode,
      },
    };
  }
  return { Type: "forward", TargetGroupArn: a.targetGroupArn };
}

function toSdkConditions(conditions: ListenerRuleCondition[]): RuleCondition[] {
  return conditions.map((c) => {
    const vals = c.values.map((v) => v.trim()).filter(Boolean);
    if (c.field === "path-pattern") return { Field: "path-pattern", PathPatternConfig: { Values: vals } };
    if (c.field === "host-header") return { Field: "host-header", HostHeaderConfig: { Values: vals } };
    return { Field: "http-request-method", HttpRequestMethodConfig: { Values: vals } };
  });
}

function parseConditions(conditions?: RuleCondition[]): ListenerRuleCondition[] {
  const out: ListenerRuleCondition[] = [];
  for (const c of conditions ?? []) {
    const field = (c.Field ?? "") as RuleConditionField;
    if (field === "path-pattern") {
      out.push({ field, values: c.PathPatternConfig?.Values ?? c.Values ?? [] });
    } else if (field === "host-header") {
      out.push({ field, values: c.HostHeaderConfig?.Values ?? c.Values ?? [] });
    } else if (field === "http-request-method") {
      out.push({ field, values: c.HttpRequestMethodConfig?.Values ?? c.Values ?? [] });
    }
  }
  return out;
}

function toTgSummary(g: TargetGroup): TargetGroupSummary {
  return {
    arn: g.TargetGroupArn ?? "",
    name: g.TargetGroupName ?? "",
    targetType: (g.TargetType ?? "instance") as TargetType,
    protocol: g.Protocol,
    port: g.Port,
    vpcId: g.VpcId,
    ipAddressType: g.IpAddressType,
    loadBalancerArns: g.LoadBalancerArns ?? [],
    healthCheckEnabled: g.HealthCheckEnabled !== false,
    healthCheckProtocol: g.HealthCheckProtocol,
    healthCheckPort: g.HealthCheckPort,
    healthCheckPath: g.HealthCheckPath,
    healthCheckIntervalSeconds: g.HealthCheckIntervalSeconds,
    healthCheckTimeoutSeconds: g.HealthCheckTimeoutSeconds,
    healthyThresholdCount: g.HealthyThresholdCount,
    unhealthyThresholdCount: g.UnhealthyThresholdCount,
    matcherHttpCode: g.Matcher?.HttpCode,
  };
}

function toLbSummary(lb: LoadBalancer): LoadBalancerSummary {
  return {
    arn: lb.LoadBalancerArn ?? "",
    name: lb.LoadBalancerName ?? "",
    dnsName: lb.DNSName ?? "",
    type: (lb.Type === "network" ? "network" : "application") as LbType,
    scheme: (lb.Scheme === "internal" ? "internal" : "internet-facing") as LbScheme,
    state: lb.State?.Code ?? "unknown",
    stateReason: lb.State?.Reason,
    vpcId: lb.VpcId,
    ipAddressType: lb.IpAddressType,
    availabilityZones: (lb.AvailabilityZones ?? []).map((az) => ({
      zoneName: az.ZoneName ?? "",
      subnetId: az.SubnetId ?? "",
    })),
    securityGroups: lb.SecurityGroups ?? [],
    createdAt: iso(lb.CreatedTime),
  };
}

function toListenerSummary(l: Listener): ListenerSummary {
  return {
    arn: l.ListenerArn ?? "",
    loadBalancerArn: l.LoadBalancerArn ?? "",
    port: l.Port ?? 80,
    protocol: l.Protocol ?? "HTTP",
    defaultAction: parseAction(l.DefaultActions),
    certificateArn: l.Certificates?.[0]?.CertificateArn,
    sslPolicy: l.SslPolicy,
  };
}

function toRuleSummary(r: Rule): ListenerRuleSummary {
  return {
    arn: r.RuleArn ?? "",
    priority: r.Priority ?? (r.IsDefault ? "default" : ""),
    isDefault: Boolean(r.IsDefault),
    conditions: parseConditions(r.Conditions),
    action: parseAction(r.Actions),
  };
}

async function readTags(client: ElasticLoadBalancingV2Client, arn: string): Promise<TagPair[]> {
  const res = await client.send(new DescribeTagsCommand({ ResourceArns: [arn] })).catch(() => null);
  return (res?.TagDescriptions?.[0]?.Tags ?? []).map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" }));
}

// ---------- Counts ----------

export async function countLoadBalancers(t: Target): Promise<number> {
  const client = await elbv2(t);
  const all = await pages(async (Marker) => {
    const r = await client.send(new DescribeLoadBalancersCommand({ Marker }));
    return { items: r.LoadBalancers, next: r.NextMarker };
  });
  return all.length;
}

export async function countTargetGroups(t: Target): Promise<number> {
  const client = await elbv2(t);
  const all = await pages(async (Marker) => {
    const r = await client.send(new DescribeTargetGroupsCommand({ Marker }));
    return { items: r.TargetGroups, next: r.NextMarker };
  });
  return all.length;
}

// ---------- Target Groups ----------

export async function listTargetGroups(t: Target): Promise<TargetGroupSummary[]> {
  const client = await elbv2(t);
  const raw = await pages(async (Marker) => {
    const r = await client.send(new DescribeTargetGroupsCommand({ Marker }));
    return { items: r.TargetGroups, next: r.NextMarker };
  });
  return raw.map(toTgSummary).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getTargetGroup(t: Target, arn: string): Promise<TargetGroupDetails> {
  const client = await elbv2(t);
  const res = await client.send(new DescribeTargetGroupsCommand({ TargetGroupArns: [arn] }));
  const g = res.TargetGroups?.[0];
  if (!g) throw new HttpError(404, "TargetGroupNotFoundException", `Target group '${arn}' not found.`);

  const [healthRes, tags] = await Promise.all([
    client.send(new DescribeTargetHealthCommand({ TargetGroupArn: arn })).catch(() => ({ TargetHealthDescriptions: [] })),
    readTags(client, arn),
  ]);

  const targets: RegisteredTarget[] = (healthRes.TargetHealthDescriptions ?? []).map((h) => ({
    id: h.Target?.Id ?? "",
    port: h.Target?.Port,
    az: h.Target?.AvailabilityZone,
    healthState: h.TargetHealth?.State ?? "unknown",
    healthReason: h.TargetHealth?.Reason,
    healthDescription: h.TargetHealth?.Description,
  }));

  return { ...toTgSummary(g), targets, tags };
}

export interface CreateTargetGroupInput {
  name: string;
  targetType: TargetType;
  protocol?: TgProtocol;
  port?: number;
  vpcId?: string;
  healthCheckEnabled: boolean;
  healthCheckPath?: string;
  healthCheckIntervalSeconds?: number;
  healthCheckTimeoutSeconds?: number;
  healthyThresholdCount?: number;
  unhealthyThresholdCount?: number;
  matcherHttpCode?: string;
  initialTargets?: { id: string; port?: number }[];
  tags: TagPair[];
}

export async function createTargetGroup(t: Target, input: CreateTargetGroupInput): Promise<{ arn: string; name: string }> {
  const client = await elbv2(t);
  const isLambda = input.targetType === "lambda";
  const isHttp = !isLambda && (input.protocol === "HTTP" || input.protocol === "HTTPS");

  const res = await client.send(
    new CreateTargetGroupCommand({
      Name: input.name,
      TargetType: input.targetType,
      ...(!isLambda
        ? {
            Protocol: input.protocol as ProtocolEnum,
            Port: input.port,
            VpcId: input.vpcId,
          }
        : {}),
      HealthCheckEnabled: input.healthCheckEnabled,
      ...(isHttp && input.healthCheckPath ? { HealthCheckPath: input.healthCheckPath } : {}),
      ...(isHttp && input.matcherHttpCode ? { Matcher: { HttpCode: input.matcherHttpCode } } : {}),
      ...(input.healthCheckIntervalSeconds ? { HealthCheckIntervalSeconds: input.healthCheckIntervalSeconds } : {}),
      ...(input.healthCheckTimeoutSeconds ? { HealthCheckTimeoutSeconds: input.healthCheckTimeoutSeconds } : {}),
      ...(input.healthyThresholdCount ? { HealthyThresholdCount: input.healthyThresholdCount } : {}),
      ...(input.unhealthyThresholdCount ? { UnhealthyThresholdCount: input.unhealthyThresholdCount } : {}),
      ...(input.tags.length ? { Tags: sdkTags(input.tags) } : {}),
    }),
  );

  const created = res.TargetGroups?.[0];
  const arn = created?.TargetGroupArn ?? "";
  if (arn && input.initialTargets?.length) {
    await registerTargets(t, { targetGroupArn: arn, targetType: input.targetType, targets: input.initialTargets });
  }
  return { arn, name: created?.TargetGroupName ?? input.name };
}

export async function modifyTargetGroupHealthCheck(
  t: Target,
  input: {
    arn: string;
    healthCheckEnabled?: boolean;
    healthCheckPath?: string;
    healthCheckIntervalSeconds?: number;
    healthCheckTimeoutSeconds?: number;
    healthyThresholdCount?: number;
    unhealthyThresholdCount?: number;
    matcherHttpCode?: string;
  },
) {
  const client = await elbv2(t);
  await client.send(
    new ModifyTargetGroupCommand({
      TargetGroupArn: input.arn,
      ...(typeof input.healthCheckEnabled === "boolean" ? { HealthCheckEnabled: input.healthCheckEnabled } : {}),
      ...(input.healthCheckPath ? { HealthCheckPath: input.healthCheckPath } : {}),
      ...(input.healthCheckIntervalSeconds ? { HealthCheckIntervalSeconds: input.healthCheckIntervalSeconds } : {}),
      ...(input.healthCheckTimeoutSeconds ? { HealthCheckTimeoutSeconds: input.healthCheckTimeoutSeconds } : {}),
      ...(input.healthyThresholdCount ? { HealthyThresholdCount: input.healthyThresholdCount } : {}),
      ...(input.unhealthyThresholdCount ? { UnhealthyThresholdCount: input.unhealthyThresholdCount } : {}),
      ...(input.matcherHttpCode ? { Matcher: { HttpCode: input.matcherHttpCode } } : {}),
    }),
  );
}

export async function registerTargets(
  t: Target,
  input: { targetGroupArn: string; targetType?: TargetType; targets: { id: string; port?: number }[] },
) {
  const client = await elbv2(t);
  let targetType = input.targetType;
  if (!targetType) {
    const tg = await client.send(new DescribeTargetGroupsCommand({ TargetGroupArns: [input.targetGroupArn] }));
    targetType = (tg.TargetGroups?.[0]?.TargetType ?? "instance") as TargetType;
  }

  if (targetType === "lambda") {
    const lambda = await getClient("lambda", t.port, t.region);
    const suffix = input.targetGroupArn.split("/").pop()?.replace(/[^a-zA-Z0-9_-]/g, "") ?? "tg";
    for (const target of input.targets) {
      await lambda
        .send(
          new AddPermissionCommand({
            FunctionName: target.id,
            StatementId: `elbv2-${suffix}`,
            Action: "lambda:InvokeFunction",
            Principal: "elasticloadbalancing.amazonaws.com",
            SourceArn: input.targetGroupArn,
          }),
        )
        .catch(() => {
          // Ignore ResourceConflictException if permission already exists.
        });
    }
  }

  await client.send(
    new RegisterTargetsCommand({
      TargetGroupArn: input.targetGroupArn,
      Targets: input.targets.map((x) => ({
        Id: x.id,
        ...(targetType !== "lambda" && x.port ? { Port: x.port } : {}),
      })),
    }),
  );
}

export async function deregisterTargets(t: Target, input: { targetGroupArn: string; targets: { id: string; port?: number }[] }) {
  const client = await elbv2(t);
  await client.send(
    new DeregisterTargetsCommand({
      TargetGroupArn: input.targetGroupArn,
      Targets: input.targets.map((x) => ({ Id: x.id, ...(x.port ? { Port: x.port } : {}) })),
    }),
  );
}

export async function deleteTargetGroup(t: Target, arn: string) {
  const client = await elbv2(t);
  await client.send(new DeleteTargetGroupCommand({ TargetGroupArn: arn }));
}

// ---------- Load Balancers, Listeners & Rules ----------

export async function listLoadBalancers(t: Target): Promise<LoadBalancerSummary[]> {
  const client = await elbv2(t);
  const raw = await pages(async (Marker) => {
    const r = await client.send(new DescribeLoadBalancersCommand({ Marker }));
    return { items: r.LoadBalancers, next: r.NextMarker };
  });
  return raw.map(toLbSummary).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getLoadBalancer(t: Target, arn: string): Promise<LoadBalancerDetails> {
  const client = await elbv2(t);
  const res = await client.send(new DescribeLoadBalancersCommand({ LoadBalancerArns: [arn] }));
  const lb = res.LoadBalancers?.[0];
  if (!lb) throw new HttpError(404, "LoadBalancerNotFoundException", `Load balancer '${arn}' not found.`);

  const [attrRes, listenersRes, tags] = await Promise.all([
    client.send(new DescribeLoadBalancerAttributesCommand({ LoadBalancerArn: arn })).catch(() => ({ Attributes: [] })),
    pages(async (Marker) => {
      const r = await client.send(new DescribeListenersCommand({ LoadBalancerArn: arn, Marker }));
      return { items: r.Listeners, next: r.NextMarker };
    }).catch(() => []),
    readTags(client, arn),
  ]);

  const attributes: Record<string, string> = {};
  for (const a of attrRes.Attributes ?? []) {
    if (a.Key) attributes[a.Key] = a.Value ?? "";
  }

  return {
    ...toLbSummary(lb),
    attributes,
    listeners: listenersRes.map(toListenerSummary).sort((a, b) => a.port - b.port),
    tags,
  };
}

export interface CreateLoadBalancerInput {
  name: string;
  type: LbType;
  scheme: LbScheme;
  subnetIds: string[];
  securityGroupIds: string[];
  deletionProtection: boolean;
  listeners: { protocol: TgProtocol; port: number; defaultAction: ListenerActionConfig }[];
  tags: TagPair[];
}

export async function createLoadBalancer(t: Target, input: CreateLoadBalancerInput): Promise<{ arn: string; name: string }> {
  const client = await elbv2(t);
  const res = await client.send(
    new CreateLoadBalancerCommand({
      Name: input.name,
      Type: input.type,
      Scheme: input.scheme,
      Subnets: input.subnetIds,
      ...(input.type === "application" && input.securityGroupIds.length ? { SecurityGroups: input.securityGroupIds } : {}),
      ...(input.tags.length ? { Tags: sdkTags(input.tags) } : {}),
    }),
  );
  const created = res.LoadBalancers?.[0];
  const arn = created?.LoadBalancerArn ?? "";

  if (arn && input.deletionProtection) {
    await client.send(
      new ModifyLoadBalancerAttributesCommand({
        LoadBalancerArn: arn,
        Attributes: [{ Key: "deletion_protection.enabled", Value: "true" }],
      }),
    );
  }

  for (const l of input.listeners) {
    await client.send(
      new CreateListenerCommand({
        LoadBalancerArn: arn,
        Protocol: l.protocol as ProtocolEnum,
        Port: l.port,
        DefaultActions: [toSdkAction(l.defaultAction)],
      }),
    );
  }

  return { arn, name: created?.LoadBalancerName ?? input.name };
}

export async function modifyLoadBalancer(
  t: Target,
  input: { arn: string; attributes?: { key: string; value: string }[]; securityGroupIds?: string[]; subnetIds?: string[] },
) {
  const client = await elbv2(t);
  if (input.attributes?.length) {
    await client.send(
      new ModifyLoadBalancerAttributesCommand({
        LoadBalancerArn: input.arn,
        Attributes: input.attributes.map((a) => ({ Key: a.key, Value: a.value })),
      }),
    );
  }
  if (input.securityGroupIds?.length) {
    await client.send(new SetSecurityGroupsCommand({ LoadBalancerArn: input.arn, SecurityGroups: input.securityGroupIds }));
  }
  if (input.subnetIds?.length) {
    await client.send(new SetSubnetsCommand({ LoadBalancerArn: input.arn, Subnets: input.subnetIds }));
  }
}

export async function deleteLoadBalancer(t: Target, arn: string) {
  const client = await elbv2(t);
  await client.send(new DeleteLoadBalancerCommand({ LoadBalancerArn: arn }));
}

export async function listListeners(t: Target, loadBalancerArn: string): Promise<ListenerSummary[]> {
  const client = await elbv2(t);
  const raw = await pages(async (Marker) => {
    const r = await client.send(new DescribeListenersCommand({ LoadBalancerArn: loadBalancerArn, Marker }));
    return { items: r.Listeners, next: r.NextMarker };
  });
  return raw.map(toListenerSummary).sort((a, b) => a.port - b.port);
}

export async function createListener(
  t: Target,
  input: { loadBalancerArn: string; protocol: TgProtocol; port: number; defaultAction: ListenerActionConfig },
) {
  const client = await elbv2(t);
  const r = await client.send(
    new CreateListenerCommand({
      LoadBalancerArn: input.loadBalancerArn,
      Protocol: input.protocol as ProtocolEnum,
      Port: input.port,
      DefaultActions: [toSdkAction(input.defaultAction)],
    }),
  );
  return { arn: r.Listeners?.[0]?.ListenerArn ?? "" };
}

export async function modifyListener(
  t: Target,
  input: { listenerArn: string; port?: number; protocol?: TgProtocol; defaultAction: ListenerActionConfig },
) {
  const client = await elbv2(t);
  await client.send(
    new ModifyListenerCommand({
      ListenerArn: input.listenerArn,
      ...(input.port ? { Port: input.port } : {}),
      ...(input.protocol ? { Protocol: input.protocol as ProtocolEnum } : {}),
      DefaultActions: [toSdkAction(input.defaultAction)],
    }),
  );
}

export async function deleteListener(t: Target, listenerArn: string) {
  const client = await elbv2(t);
  await client.send(new DeleteListenerCommand({ ListenerArn: listenerArn }));
}

export async function listListenerRules(t: Target, listenerArn: string): Promise<ListenerRuleSummary[]> {
  const client = await elbv2(t);
  const raw = await pages(async (Marker) => {
    const r = await client.send(new DescribeRulesCommand({ ListenerArn: listenerArn, Marker }));
    return { items: r.Rules, next: r.NextMarker };
  });
  return raw.map(toRuleSummary).sort((a, b) => {
    if (a.isDefault) return 1;
    if (b.isDefault) return -1;
    return Number(a.priority) - Number(b.priority);
  });
}

export async function createListenerRule(
  t: Target,
  input: { listenerArn: string; priority: number; conditions: ListenerRuleCondition[]; action: ListenerActionConfig },
) {
  const client = await elbv2(t);
  const r = await client.send(
    new CreateRuleCommand({
      ListenerArn: input.listenerArn,
      Priority: input.priority,
      Conditions: toSdkConditions(input.conditions),
      Actions: [toSdkAction(input.action)],
    }),
  );
  return { arn: r.Rules?.[0]?.RuleArn ?? "" };
}

export async function modifyListenerRule(
  t: Target,
  input: { ruleArn: string; conditions: ListenerRuleCondition[]; action: ListenerActionConfig },
) {
  const client = await elbv2(t);
  await client.send(
    new ModifyRuleCommand({
      RuleArn: input.ruleArn,
      Conditions: toSdkConditions(input.conditions),
      Actions: [toSdkAction(input.action)],
    }),
  );
}

export async function deleteListenerRule(t: Target, ruleArn: string) {
  const client = await elbv2(t);
  await client.send(new DeleteRuleCommand({ RuleArn: ruleArn }));
}

export async function updateElbTags(t: Target, arn: string, tags: TagPair[]) {
  const client = await elbv2(t);
  const current = await readTags(client, arn);
  const nextKeys = new Set(tags.map((x) => x.key));
  const remove = current.map((x) => x.key).filter((k) => !nextKeys.has(k));
  if (remove.length) await client.send(new RemoveTagsCommand({ ResourceArns: [arn], TagKeys: remove }));
  if (tags.length) await client.send(new AddTagsCommand({ ResourceArns: [arn], Tags: sdkTags(tags) }));
}

// ---------- Live ALB Local Endpoint Test (SSRF-safe) ----------

export async function testAlbEndpoint(
  t: Target,
  input: { loadBalancerArn: string; method: string; path: string; hostHeader?: string; body?: string },
): Promise<AlbTestResult> {
  const client = await elbv2(t);
  const res = await client.send(new DescribeLoadBalancersCommand({ LoadBalancerArns: [input.loadBalancerArn] }));
  const lb = res.LoadBalancers?.[0];
  if (!lb) throw new HttpError(404, "LoadBalancerNotFoundException", "Load balancer not found.");
  if (lb.Type !== "application") {
    throw new HttpError(400, "ValidationException", "HTTP endpoint testing is only supported for Application Load Balancers.");
  }

  // Strictly connect only to the loopback 127.0.0.1:<port> socket reported by the emulator itself.
  const dns = lb.DNSName ?? "";
  if (!/^127\.0\.0\.1:\d{1,5}$/.test(dns)) {
    throw new HttpError(400, "ValidationException", `Load balancer DNS "${dns}" is not a local emulator endpoint.`);
  }
  const [host, portStr] = dns.split(":");
  const port = Number(portStr);
  const cleanPath = input.path.startsWith("/") ? input.path : `/${input.path}`;
  const method = ["GET", "POST", "PUT", "DELETE", "HEAD"].includes(input.method.toUpperCase())
    ? input.method.toUpperCase()
    : "GET";
  const url = `http://${dns}${cleanPath}`;
  const started = performance.now();

  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host,
        port,
        path: cleanPath,
        method,
        timeout: 10_000,
        headers: {
          Host: input.hostHeader?.trim() || dns,
          ...(input.body ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(input.body) } : {}),
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const maxBytes = 256 * 1024;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size <= maxBytes) chunks.push(chunk);
        });
        response.on("end", () => {
          const headers: Record<string, string> = {};
          for (const [k, v] of Object.entries(response.headers)) {
            if (v !== undefined) headers[k] = Array.isArray(v) ? v.join(", ") : v;
          }
          resolve({
            url,
            status: response.statusCode ?? 0,
            statusText: response.statusMessage ?? "",
            headers,
            body: Buffer.concat(chunks).toString("utf8"),
            durationMs: Math.round(performance.now() - started),
          });
        });
        response.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new HttpError(504, "Timeout", "The load balancer request timed out.")));
    req.on("error", (err) => reject(new HttpError(502, "BadGateway", err.message)));
    if (input.body) req.write(input.body);
    req.end();
  });
}

// ---------- CloudWatch ELB Metrics ----------

export async function getElbMetrics(t: Target, input: { arn: string; type: LbType; hours: number }) {
  const cw = await getClient("cloudwatch", t.port, t.region);
  const end = new Date();
  const start = new Date(end.getTime() - input.hours * 3600_000);
  const period = input.hours <= 3 ? 60 : input.hours <= 24 ? 300 : 3600;
  const ns = input.type === "network" ? "AWS/NetworkELB" : "AWS/ApplicationELB";
  const dim = [{ Name: "LoadBalancer", Value: lbDimensionFromArn(input.arn) }];

  const defs =
    input.type === "network"
      ? ([
          { group: "activeFlows", id: "af", metric: "ActiveFlowCount", stat: "Average", label: "Active flows" },
          { group: "newFlows", id: "nf", metric: "NewFlowCount", stat: "Sum", label: "New flows" },
          { group: "processedBytes", id: "pb", metric: "ProcessedBytes", stat: "Sum", label: "Processed bytes" },
          { group: "healthyHosts", id: "hh", metric: "HealthyHostCount", stat: "Average", label: "Healthy hosts" },
        ] as const)
      : ([
          { group: "requests", id: "req", metric: "RequestCount", stat: "Sum", label: "Request count" },
          { group: "latency", id: "lat", metric: "TargetResponseTime", stat: "Average", label: "Target response time" },
          { group: "http2xx", id: "c2", metric: "HTTPCode_Target_2XX_Count", stat: "Sum", label: "Target 2XX" },
          { group: "http5xx", id: "c5", metric: "HTTPCode_ELB_5XX_Count", stat: "Sum", label: "ELB 5XX" },
          { group: "healthyHosts", id: "hh", metric: "HealthyHostCount", stat: "Average", label: "Healthy hosts" },
        ] as const);

  const queries: MetricDataQuery[] = defs.map((d) => ({
    Id: d.id,
    MetricStat: { Metric: { Namespace: ns, MetricName: d.metric, Dimensions: dim }, Period: period, Stat: d.stat },
  }));

  const res = await cw
    .send(new GetMetricDataCommand({ StartTime: start, EndTime: end, MetricDataQueries: queries }))
    .catch(() => ({ MetricDataResults: [] }));

  const out: Record<string, MetricSeries[]> = {};
  for (const d of defs) {
    const r = res.MetricDataResults?.find((x) => x.Id === d.id);
    const points = (r?.Timestamps ?? [])
      .map((ts, i) => ({ x: ts.toISOString(), y: r!.Values![i] }))
      .sort((a, b) => a.x.localeCompare(b.x));
    out[d.group] = points.length ? [{ id: d.id, label: d.label, points }] : [];
  }
  return out;
}
