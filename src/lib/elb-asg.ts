/**
 * Shared types, status indicators, rule formatters, and validators for
 * Elastic Load Balancing (ALB/NLB + Target Groups), EC2 Launch Templates,
 * and EC2 Auto Scaling Groups. Pure functions: safe in browser and server.
 */

export interface TagPair {
  key: string;
  value: string;
}

// ---------- Target Groups ----------

export type TargetType = "instance" | "ip" | "lambda";
export type TgProtocol = "HTTP" | "HTTPS" | "TCP" | "TLS" | "UDP" | "TCP_UDP";

export interface RegisteredTarget {
  id: string;
  port?: number;
  az?: string;
  healthState: string;
  healthReason?: string;
  healthDescription?: string;
}

export interface TargetGroupSummary {
  arn: string;
  name: string;
  targetType: TargetType;
  protocol?: string;
  port?: number;
  vpcId?: string;
  ipAddressType?: string;
  loadBalancerArns: string[];
  healthCheckEnabled: boolean;
  healthCheckProtocol?: string;
  healthCheckPort?: string;
  healthCheckPath?: string;
  healthCheckIntervalSeconds?: number;
  healthCheckTimeoutSeconds?: number;
  healthyThresholdCount?: number;
  unhealthyThresholdCount?: number;
  matcherHttpCode?: string;
}

export interface TargetGroupDetails extends TargetGroupSummary {
  targets: RegisteredTarget[];
  tags: TagPair[];
}

// ---------- Load Balancers, Listeners & Rules ----------

export type LbType = "application" | "network";
export type LbScheme = "internet-facing" | "internal";

export type ListenerActionConfig =
  | { type: "forward"; targetGroupArn: string }
  | { type: "fixed-response"; statusCode: string; contentType: string; messageBody: string }
  | {
      type: "redirect";
      protocol: string;
      port: string;
      host: string;
      path: string;
      query: string;
      statusCode: "HTTP_301" | "HTTP_302";
    };

export interface ListenerSummary {
  arn: string;
  loadBalancerArn: string;
  port: number;
  protocol: string;
  defaultAction: ListenerActionConfig;
  certificateArn?: string;
  sslPolicy?: string;
}

export type RuleConditionField = "path-pattern" | "host-header" | "http-request-method";

export interface ListenerRuleCondition {
  field: RuleConditionField;
  values: string[];
}

export interface ListenerRuleSummary {
  arn: string;
  priority: string;
  isDefault: boolean;
  conditions: ListenerRuleCondition[];
  action: ListenerActionConfig;
}

export interface LoadBalancerSummary {
  arn: string;
  name: string;
  dnsName: string;
  type: LbType;
  scheme: LbScheme;
  state: string;
  stateReason?: string;
  vpcId?: string;
  ipAddressType?: string;
  availabilityZones: { zoneName: string; subnetId: string }[];
  securityGroups: string[];
  createdAt?: string;
}

export interface LoadBalancerDetails extends LoadBalancerSummary {
  attributes: Record<string, string>;
  listeners: ListenerSummary[];
  tags: TagPair[];
}

export interface AlbTestResult {
  url: string;
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  durationMs: number;
}

// ---------- Launch Templates ----------

export interface LaunchTemplateSummary {
  id: string;
  name: string;
  defaultVersionNumber: number;
  latestVersionNumber: number;
  createdBy?: string;
  createdAt?: string;
  tags: TagPair[];
}

export interface LaunchTemplateVersionData {
  imageId?: string;
  instanceType?: string;
  keyName?: string;
  securityGroupIds: string[];
  iamInstanceProfile?: string;
  userData?: string;
  volumeSize?: number;
  volumeType?: string;
  deleteOnTermination?: boolean;
  associatePublicIp?: boolean;
}

export interface LaunchTemplateVersionInfo {
  versionNumber: number;
  description?: string;
  createdAt?: string;
  isDefault: boolean;
  data: LaunchTemplateVersionData;
}

export interface LaunchTemplateDetails {
  template: LaunchTemplateSummary;
  versions: LaunchTemplateVersionInfo[];
}

// ---------- Auto Scaling Groups ----------

export interface AsgInstanceInfo {
  id: string;
  instanceType?: string;
  az?: string;
  lifecycleState: string;
  healthStatus: string;
  launchTemplateId?: string;
  launchTemplateName?: string;
  launchTemplateVersion?: string;
  protectedFromScaleIn: boolean;
}

export interface ScalingPolicySummary {
  name: string;
  arn: string;
  policyType: string;
  targetTracking?: {
    metricType: string;
    targetValue: number;
    disableScaleIn: boolean;
  };
  adjustmentType?: string;
  scalingAdjustment?: number;
  cooldown?: number;
  alarms: { name: string; arn: string }[];
}

export interface ScalingActivityInfo {
  id: string;
  cause: string;
  description: string;
  statusCode: string;
  startTime?: string;
  endTime?: string;
  progress?: number;
}

export interface InstanceRefreshInfo {
  id: string;
  status: string;
  statusReason?: string;
  percentageComplete?: number;
  instancesToUpdate?: number;
  startTime?: string;
  endTime?: string;
}

export interface AutoScalingGroupSummary {
  name: string;
  arn: string;
  status?: string;
  launchTemplate?: { id: string; name: string; version: string };
  minSize: number;
  maxSize: number;
  desiredCapacity: number;
  defaultCooldown: number;
  availabilityZones: string[];
  subnetIds: string[];
  targetGroupArns: string[];
  healthCheckType: "EC2" | "ELB";
  healthCheckGracePeriod: number;
  instances: AsgInstanceInfo[];
  createdAt?: string;
  tags: TagPair[];
}

export interface AutoScalingGroupDetails extends AutoScalingGroupSummary {
  policies: ScalingPolicySummary[];
  activities: ScalingActivityInfo[];
  refreshes: InstanceRefreshInfo[];
}

export const TARGET_TRACKING_METRICS = [
  { value: "ASGAverageCPUUtilization", label: "Average CPU utilization (%)" },
  { value: "ASGAverageNetworkIn", label: "Average network in (bytes)" },
  { value: "ASGAverageNetworkOut", label: "Average network out (bytes)" },
] as const;

// ---------- Status, Dimension & Formatting Helpers ----------

export type StatusType = "success" | "in-progress" | "warning" | "error" | "stopped" | "pending";

export function lbStateIndicator(state: string): { type: StatusType; label: string } {
  const s = state.toLowerCase();
  if (s === "active") return { type: "success", label: "Active" };
  if (s === "provisioning") return { type: "in-progress", label: "Provisioning" };
  if (s === "active_impaired") return { type: "warning", label: "Active impaired" };
  if (s === "failed") return { type: "error", label: "Failed" };
  return { type: "pending", label: state || "Unknown" };
}

export function pollLb(states: string[]): number {
  return states.some((s) => s.toLowerCase() === "provisioning") ? 2000 : 0;
}

export function targetHealthIndicator(state: string): { type: StatusType; label: string } {
  const s = state.toLowerCase();
  if (s === "healthy") return { type: "success", label: "Healthy" };
  if (s === "initial" || s === "draining") return { type: "in-progress", label: s === "initial" ? "Initial" : "Draining" };
  if (s === "unhealthy" || s === "unavailable") return { type: "error", label: s === "unhealthy" ? "Unhealthy" : "Unavailable" };
  if (s === "unused") return { type: "stopped", label: "Unused" };
  return { type: "pending", label: state || "Unknown" };
}

export function asgLifecycleIndicator(state: string): { type: StatusType; label: string } {
  if (state === "InService") return { type: "success", label: "InService" };
  if (state.startsWith("Pending") || state.startsWith("Terminating") || state === "Detaching") {
    return { type: "in-progress", label: state };
  }
  if (state === "Standby") return { type: "stopped", label: "Standby" };
  return { type: "pending", label: state || "Unknown" };
}

export function lbDimensionFromArn(arn: string): string {
  const marker = "loadbalancer/";
  const idx = arn.indexOf(marker);
  return idx >= 0 ? arn.slice(idx + marker.length) : arn;
}

export function formatActionSummary(action: ListenerActionConfig, tgNameByArn: Record<string, string> = {}): string {
  if (action.type === "forward") {
    const name = tgNameByArn[action.targetGroupArn] ?? action.targetGroupArn.split("/")[1] ?? action.targetGroupArn;
    return `Forward to ${name}`;
  }
  if (action.type === "fixed-response") {
    return `Return fixed response ${action.statusCode} (${action.contentType || "text/plain"})`;
  }
  const proto = action.protocol || "#{protocol}";
  const host = action.host || "#{host}";
  const port = action.port && action.port !== "#{port}" ? `:${action.port}` : "";
  const path = action.path || "/#{path}";
  return `Redirect (${action.statusCode === "HTTP_302" ? "302" : "301"}) to ${proto}://${host}${port}${path}`;
}

export function formatConditionSummary(conditions: ListenerRuleCondition[]): string {
  if (!conditions.length) return "Default (matches all requests)";
  return conditions
    .map((c) => {
      const label =
        c.field === "path-pattern" ? "Path" : c.field === "host-header" ? "Host header" : "HTTP method";
      return `${label} is ${c.values.join(" OR ")}`;
    })
    .join(" AND ");
}

// ---------- Validators ----------

export function loadBalancerNameError(name: string): string | null {
  if (!name) return "Enter a load balancer name.";
  if (name.length > 32) return "Load balancer name must be 32 characters or fewer.";
  if (!/^[a-zA-Z0-9-]+$/.test(name)) return "Load balancer name can contain only letters, digits, and hyphens.";
  if (name.startsWith("-") || name.endsWith("-")) return "Load balancer name cannot begin or end with a hyphen.";
  if (name.toLowerCase().startsWith("internal-")) return 'Load balancer name cannot start with "internal-".';
  return null;
}

export function targetGroupNameError(name: string): string | null {
  if (!name) return "Enter a target group name.";
  if (name.length > 32) return "Target group name must be 32 characters or fewer.";
  if (!/^[a-zA-Z0-9-]+$/.test(name)) return "Target group name can contain only letters, digits, and hyphens.";
  if (name.startsWith("-") || name.endsWith("-")) return "Target group name cannot begin or end with a hyphen.";
  return null;
}

export function lbSubnetsError(type: LbType, subnetAzs: string[]): string | null {
  const seen = new Set<string>();
  for (const az of subnetAzs) {
    if (seen.has(az)) return `Select at most one subnet per Availability Zone (duplicate: ${az}).`;
    seen.add(az);
  }
  if (type === "application" && seen.size < 2) {
    return "Application Load Balancers require at least two subnets in two distinct Availability Zones.";
  }
  if (type === "network" && seen.size < 1) {
    return "Select at least one subnet in an Availability Zone.";
  }
  return null;
}

export function listenerRuleError(
  priority: number,
  conditions: ListenerRuleCondition[],
  action: ListenerActionConfig,
): string | null {
  if (!Number.isInteger(priority) || priority < 1 || priority > 50000) {
    return "Priority must be a whole number between 1 and 50,000.";
  }
  if (!conditions.length || conditions.some((c) => !c.values.length || c.values.every((v) => !v.trim()))) {
    return "Add at least one condition with a non-empty value.";
  }
  return listenerActionError(action);
}

export function listenerActionError(action: ListenerActionConfig): string | null {
  if (action.type === "forward") {
    if (!action.targetGroupArn) return "Choose a target group to forward traffic to.";
    return null;
  }
  if (action.type === "fixed-response") {
    const code = Number(action.statusCode);
    if (!Number.isInteger(code) || code < 200 || code > 599) return "Fixed response status code must be between 200 and 599.";
    return null;
  }
  if (action.statusCode !== "HTTP_301" && action.statusCode !== "HTTP_302") {
    return "Choose HTTP_301 or HTTP_302 redirect status.";
  }
  return null;
}

export function launchTemplateNameError(name: string): string | null {
  if (!name) return "Enter a launch template name.";
  if (name.length < 3 || name.length > 128) return "Launch template name must be 3 to 128 characters long.";
  if (!/^[a-zA-Z0-9()._/-]+$/.test(name)) {
    return "Launch template name can contain only letters, digits, and ( ) . _ / -.";
  }
  return null;
}

export function asgNameError(name: string): string | null {
  if (!name) return "Enter an Auto Scaling group name.";
  if (name.length > 255) return "Auto Scaling group name must be 255 characters or fewer.";
  if (!/^[\x20-\x7e]+$/.test(name)) return "Auto Scaling group name must contain printable ASCII characters.";
  return null;
}

export function asgCapacityError(min: number, desired: number, max: number): string | null {
  if (!Number.isInteger(min) || !Number.isInteger(desired) || !Number.isInteger(max)) {
    return "Capacity values must be whole numbers.";
  }
  if (min < 0 || max < 0 || desired < 0) return "Capacity values cannot be negative.";
  if (min > max) return "Minimum capacity cannot exceed maximum capacity.";
  if (desired < min || desired > max) return "Desired capacity must be between minimum and maximum capacity.";
  return null;
}

export function asgSubnetsError(subnetIds: string[]): string | null {
  if (!subnetIds.length) return "Select at least one subnet.";
  return null;
}
