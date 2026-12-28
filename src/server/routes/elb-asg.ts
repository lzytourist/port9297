import "server-only";
import {
  asgCapacityError,
  asgNameError,
  asgSubnetsError,
  launchTemplateNameError,
  listenerActionError,
  listenerRuleError,
  loadBalancerNameError,
  targetGroupNameError,
  type LbScheme,
  type LbType,
  type ListenerActionConfig,
  type ListenerRuleCondition,
  type RuleConditionField,
  type TagPair,
  type TargetType,
  type TgProtocol,
  type LaunchTemplateVersionData,
} from "@/lib/elb-asg";
import { HttpError } from "@/server/http";
import { obj } from "@/server/routes/sqs";
import type { CreateAsgInput } from "@/server/services/autoscaling";
import type { CreateLoadBalancerInput, CreateTargetGroupInput } from "@/server/services/elb";

export { obj };

const bad = (message: string) => new HttpError(400, "ValidationException", message);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const check = <T,>(value: T, problem: string | null): T => {
  if (problem) throw bad(problem);
  return value;
};

const VALID_PROTOCOLS = new Set<TgProtocol>(["HTTP", "HTTPS", "TCP", "TLS", "UDP", "TCP_UDP"]);
const VALID_FIELDS = new Set<RuleConditionField>(["path-pattern", "host-header", "http-request-method"]);

export function arnQuery(request: Request, name = "arn"): string {
  const arn = new URL(request.url).searchParams.get(name)?.trim() ?? "";
  if (!arn.startsWith("arn:aws:elasticloadbalancing:")) throw bad("Specify a valid ELB resource ARN.");
  return arn;
}

export function tagsParam(v: unknown): TagPair[] {
  return (Array.isArray(v) ? v : [])
    .map((x) => ({ key: str(obj(x).key).trim(), value: str(obj(x).value) }))
    .filter((t) => Boolean(t.key));
}

export function parseActionParam(v: unknown): ListenerActionConfig {
  const x = obj(v);
  let action: ListenerActionConfig;
  if (x.type === "fixed-response") {
    action = {
      type: "fixed-response",
      statusCode: str(x.statusCode) || "200",
      contentType: str(x.contentType) || "text/plain",
      messageBody: str(x.messageBody),
    };
  } else if (x.type === "redirect") {
    action = {
      type: "redirect",
      protocol: str(x.protocol) || "HTTPS",
      port: str(x.port) || "443",
      host: str(x.host) || "#{host}",
      path: str(x.path) || "/#{path}",
      query: str(x.query) || "#{query}",
      statusCode: x.statusCode === "HTTP_302" ? "HTTP_302" : "HTTP_301",
    };
  } else {
    action = { type: "forward", targetGroupArn: str(x.targetGroupArn).trim() };
  }
  return check(action, listenerActionError(action));
}

export function parseConditionsParam(v: unknown): ListenerRuleCondition[] {
  return (Array.isArray(v) ? v : [])
    .map((item) => {
      const r = obj(item);
      const field = VALID_FIELDS.has(r.field as RuleConditionField) ? (r.field as RuleConditionField) : "path-pattern";
      const values = strs(r.values).map((s) => s.trim()).filter(Boolean);
      return { field, values };
    })
    .filter((c) => c.values.length > 0);
}

export function createTargetGroupParam(v: unknown): CreateTargetGroupInput {
  const x = obj(v);
  const name = check(str(x.name).trim(), targetGroupNameError(str(x.name).trim()));
  const targetType: TargetType = x.targetType === "ip" || x.targetType === "lambda" ? x.targetType : "instance";
  const protocolRaw = str(x.protocol) as TgProtocol;
  const protocol: TgProtocol | undefined = targetType === "lambda" ? undefined : VALID_PROTOCOLS.has(protocolRaw) ? protocolRaw : "HTTP";
  const port = targetType === "lambda" ? undefined : num(x.port, 80);
  const vpcId = targetType === "lambda" ? undefined : str(x.vpcId).trim();
  if (targetType !== "lambda" && !vpcId) throw bad("Choose a VPC.");

  const initialTargets = Array.isArray(x.initialTargets)
    ? x.initialTargets
        .map((t) => ({ id: str(obj(t).id).trim(), port: typeof obj(t).port === "number" ? Number(obj(t).port) : undefined }))
        .filter((t) => Boolean(t.id))
    : undefined;

  return {
    name,
    targetType,
    protocol,
    port,
    vpcId,
    healthCheckEnabled: x.healthCheckEnabled !== false,
    healthCheckPath: str(x.healthCheckPath).trim() || undefined,
    healthCheckIntervalSeconds: typeof x.healthCheckIntervalSeconds === "number" ? x.healthCheckIntervalSeconds : undefined,
    healthCheckTimeoutSeconds: typeof x.healthCheckTimeoutSeconds === "number" ? x.healthCheckTimeoutSeconds : undefined,
    healthyThresholdCount: typeof x.healthyThresholdCount === "number" ? x.healthyThresholdCount : undefined,
    unhealthyThresholdCount: typeof x.unhealthyThresholdCount === "number" ? x.unhealthyThresholdCount : undefined,
    matcherHttpCode: str(x.matcherHttpCode).trim() || undefined,
    initialTargets,
    tags: tagsParam(x.tags),
  };
}

export function createLoadBalancerParam(v: unknown): CreateLoadBalancerInput {
  const x = obj(v);
  const name = check(str(x.name).trim(), loadBalancerNameError(str(x.name).trim()));
  const type: LbType = x.type === "network" ? "network" : "application";
  const scheme: LbScheme = x.scheme === "internal" ? "internal" : "internet-facing";
  const subnetIds = strs(x.subnetIds).filter(Boolean);
  if (type === "application" && subnetIds.length < 2) {
    throw bad("Select at least two subnets in two distinct Availability Zones.");
  }
  if (subnetIds.length < 1) throw bad("Select at least one subnet.");

  const listeners = (Array.isArray(x.listeners) ? x.listeners : []).map((l) => {
    const r = obj(l);
    const proto = VALID_PROTOCOLS.has(r.protocol as TgProtocol) ? (r.protocol as TgProtocol) : type === "network" ? "TCP" : "HTTP";
    const port = num(r.port, 80);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw bad("Listener port must be between 1 and 65535.");
    return { protocol: proto, port, defaultAction: parseActionParam(r.defaultAction) };
  });

  return {
    name,
    type,
    scheme,
    subnetIds,
    securityGroupIds: strs(x.securityGroupIds).filter(Boolean),
    deletionProtection: x.deletionProtection === true,
    listeners,
    tags: tagsParam(x.tags),
  };
}

export function createRuleParam(v: unknown) {
  const x = obj(v);
  const listenerArn = str(x.listenerArn).trim();
  if (!listenerArn.startsWith("arn:aws:elasticloadbalancing:")) throw bad("Specify a valid listener ARN.");
  const priority = num(x.priority, 0);
  const conditions = parseConditionsParam(x.conditions);
  const action = parseActionParam(x.action);
  check(priority, listenerRuleError(priority, conditions, action));
  return { listenerArn, priority, conditions, action };
}

export function parseLaunchTemplateData(v: unknown): LaunchTemplateVersionData {
  const x = obj(v);
  return {
    imageId: str(x.imageId).trim() || undefined,
    instanceType: str(x.instanceType).trim() || undefined,
    keyName: str(x.keyName).trim() || undefined,
    securityGroupIds: strs(x.securityGroupIds).filter(Boolean),
    iamInstanceProfile: str(x.iamInstanceProfile).trim() || undefined,
    userData: str(x.userData) || undefined,
    volumeSize: typeof x.volumeSize === "number" && x.volumeSize > 0 ? Math.round(x.volumeSize) : undefined,
    volumeType: str(x.volumeType).trim() || undefined,
    deleteOnTermination: x.deleteOnTermination !== false,
  };
}

export function createLaunchTemplateParam(v: unknown) {
  const x = obj(v);
  const name = check(str(x.name).trim(), launchTemplateNameError(str(x.name).trim()));
  const data = parseLaunchTemplateData(x.data);
  if (!data.imageId) throw bad("Choose an AMI for the launch template.");
  if (!data.instanceType) throw bad("Choose an instance type for the launch template.");
  return {
    name,
    versionDescription: str(x.versionDescription).trim() || undefined,
    data,
    tags: tagsParam(x.tags),
  };
}

export function createAsgParam(v: unknown): CreateAsgInput {
  const x = obj(v);
  const name = check(str(x.name).trim(), asgNameError(str(x.name).trim()));
  const launchTemplateId = str(x.launchTemplateId).trim();
  if (!launchTemplateId) throw bad("Choose a launch template.");
  const minSize = num(x.minSize, 0);
  const desiredCapacity = num(x.desiredCapacity, 1);
  const maxSize = num(x.maxSize, 1);
  check(desiredCapacity, asgCapacityError(minSize, desiredCapacity, maxSize));
  const subnetIds = check(strs(x.subnetIds).filter(Boolean), asgSubnetsError(strs(x.subnetIds).filter(Boolean)));
  const healthCheckType = x.healthCheckType === "ELB" ? "ELB" : "EC2";
  const healthCheckGracePeriod = Math.max(0, Math.round(num(x.healthCheckGracePeriod, 300)));
  const targetTrackingCpu =
    typeof x.targetTrackingCpu === "number" && Number.isFinite(x.targetTrackingCpu) && x.targetTrackingCpu > 0
      ? x.targetTrackingCpu
      : undefined;

  return {
    name,
    launchTemplateId,
    launchTemplateVersion: str(x.launchTemplateVersion).trim() || "$Default",
    minSize,
    maxSize,
    desiredCapacity,
    subnetIds,
    targetGroupArns: strs(x.targetGroupArns).filter(Boolean),
    healthCheckType,
    healthCheckGracePeriod,
    targetTrackingCpu,
    tags: tagsParam(x.tags),
  };
}
