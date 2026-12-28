import { HttpError, readJson, route, targetOf } from "@/server/http";
import { asgCapacityError } from "@/lib/elb-asg";
import { obj } from "@/server/routes/elb-asg";
import {
  cancelInstanceRefresh,
  deleteAutoScalingGroup,
  deleteScalingPolicy,
  executeScalingPolicy,
  getAutoScalingGroup,
  putScalingPolicy,
  startInstanceRefresh,
  updateAutoScalingGroup,
} from "@/server/services/autoscaling";

function nameQuery(request: Request): string {
  const name = new URL(request.url).searchParams.get("name")?.trim() ?? "";
  if (!name) throw new HttpError(400, "ValidationException", "Specify an Auto Scaling group name.");
  return name;
}

export const GET = route(async (request) => Response.json(await getAutoScalingGroup(targetOf(request), nameQuery(request))));

export const PATCH = route(async (request) => {
  const body = obj(await readJson<unknown>(request));
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : nameQuery(request);
  const minSize = typeof body.minSize === "number" ? body.minSize : undefined;
  const maxSize = typeof body.maxSize === "number" ? body.maxSize : undefined;
  const desiredCapacity = typeof body.desiredCapacity === "number" ? body.desiredCapacity : undefined;
  if (minSize !== undefined && maxSize !== undefined && desiredCapacity !== undefined) {
    const err = asgCapacityError(minSize, desiredCapacity, maxSize);
    if (err) throw new HttpError(400, "ValidationException", err);
  }
  await updateAutoScalingGroup(targetOf(request), {
    name,
    minSize,
    maxSize,
    desiredCapacity,
    launchTemplateId: typeof body.launchTemplateId === "string" ? body.launchTemplateId.trim() || undefined : undefined,
    launchTemplateVersion: typeof body.launchTemplateVersion === "string" ? body.launchTemplateVersion.trim() || undefined : undefined,
    subnetIds: Array.isArray(body.subnetIds) ? body.subnetIds.filter((x): x is string => typeof x === "string") : undefined,
    healthCheckType: body.healthCheckType === "ELB" ? "ELB" : body.healthCheckType === "EC2" ? "EC2" : undefined,
    healthCheckGracePeriod: typeof body.healthCheckGracePeriod === "number" ? body.healthCheckGracePeriod : undefined,
    targetGroupArns: Array.isArray(body.targetGroupArns)
      ? body.targetGroupArns.filter((x): x is string => typeof x === "string")
      : undefined,
  });
  return new Response(null, { status: 204 });
});

export const POST = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const groupName = typeof body.name === "string" && body.name.trim() ? body.name.trim() : nameQuery(request);

  if (body.action === "put-policy") {
    const policyName = typeof body.policyName === "string" ? body.policyName.trim() : "";
    if (!policyName) throw new HttpError(400, "ValidationException", "Enter a policy name.");
    if (body.policyType === "SimpleScaling") {
      const adjustmentType =
        body.adjustmentType === "ExactCapacity" || body.adjustmentType === "PercentChangeInCapacity"
          ? body.adjustmentType
          : "ChangeInCapacity";
      const scalingAdjustment = Math.round(Number(body.scalingAdjustment ?? 1));
      const cooldown = Math.max(0, Math.round(Number(body.cooldown ?? 300)));
      return Response.json(
        await putScalingPolicy(t, { groupName, policyName, policyType: "SimpleScaling", adjustmentType, scalingAdjustment, cooldown }),
        { status: 201 },
      );
    }
    const metricType =
      body.metricType === "ASGAverageNetworkIn" || body.metricType === "ASGAverageNetworkOut"
        ? body.metricType
        : "ASGAverageCPUUtilization";
    const targetValue = Number(body.targetValue ?? 50);
    if (!Number.isFinite(targetValue) || targetValue <= 0) {
      throw new HttpError(400, "ValidationException", "Target value must be greater than 0.");
    }
    return Response.json(
      await putScalingPolicy(t, {
        groupName,
        policyName,
        policyType: "TargetTrackingScaling",
        metricType,
        targetValue,
        disableScaleIn: body.disableScaleIn === true,
      }),
      { status: 201 },
    );
  }

  if (body.action === "execute-policy") {
    const policyName = typeof body.policyName === "string" ? body.policyName.trim() : "";
    if (!policyName) throw new HttpError(400, "ValidationException", "Specify a policy name.");
    await executeScalingPolicy(t, { groupName, policyName });
    return new Response(null, { status: 204 });
  }

  if (body.action === "delete-policy") {
    const policyName = typeof body.policyName === "string" ? body.policyName.trim() : "";
    if (!policyName) throw new HttpError(400, "ValidationException", "Specify a policy name.");
    await deleteScalingPolicy(t, { groupName, policyName });
    return new Response(null, { status: 204 });
  }

  if (body.action === "start-refresh") {
    return Response.json(await startInstanceRefresh(t, groupName), { status: 201 });
  }
  if (body.action === "cancel-refresh") {
    await cancelInstanceRefresh(t, groupName);
    return new Response(null, { status: 204 });
  }
  throw new HttpError(400, "ValidationException", "Unsupported Auto Scaling group action.");
});

export const DELETE = route(async (request) => {
  const name = nameQuery(request);
  const forceDelete = new URL(request.url).searchParams.get("force") !== "false";
  await deleteAutoScalingGroup(targetOf(request), { name, forceDelete });
  return new Response(null, { status: 204 });
});
