import { HttpError, readJson, route, targetOf } from "@/server/http";
import type { TargetType } from "@/lib/elb-asg";
import { arnQuery, obj, tagsParam } from "@/server/routes/elb-asg";
import {
  deleteTargetGroup,
  deregisterTargets,
  getTargetGroup,
  modifyTargetGroupHealthCheck,
  registerTargets,
  updateElbTags,
} from "@/server/services/elb";

export const GET = route(async (request) => Response.json(await getTargetGroup(targetOf(request), arnQuery(request))));

export const PATCH = route(async (request) => {
  const body = obj(await readJson<unknown>(request));
  const arn = typeof body.arn === "string" && body.arn.startsWith("arn:aws:elasticloadbalancing:") ? body.arn : arnQuery(request);
  await modifyTargetGroupHealthCheck(targetOf(request), {
    arn,
    healthCheckEnabled: typeof body.healthCheckEnabled === "boolean" ? body.healthCheckEnabled : undefined,
    healthCheckPath: typeof body.healthCheckPath === "string" ? body.healthCheckPath.trim() || undefined : undefined,
    healthCheckIntervalSeconds: typeof body.healthCheckIntervalSeconds === "number" ? body.healthCheckIntervalSeconds : undefined,
    healthCheckTimeoutSeconds: typeof body.healthCheckTimeoutSeconds === "number" ? body.healthCheckTimeoutSeconds : undefined,
    healthyThresholdCount: typeof body.healthyThresholdCount === "number" ? body.healthyThresholdCount : undefined,
    unhealthyThresholdCount: typeof body.unhealthyThresholdCount === "number" ? body.unhealthyThresholdCount : undefined,
    matcherHttpCode: typeof body.matcherHttpCode === "string" ? body.matcherHttpCode.trim() || undefined : undefined,
  });
  return new Response(null, { status: 204 });
});

export const POST = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const arn = typeof body.arn === "string" && body.arn.startsWith("arn:aws:elasticloadbalancing:") ? body.arn : arnQuery(request);

  if (body.action === "tags") {
    await updateElbTags(t, arn, tagsParam(body.tags));
    return new Response(null, { status: 204 });
  }

  const targets = (Array.isArray(body.targets) ? body.targets : [])
    .map((x) => ({
      id: typeof obj(x).id === "string" ? String(obj(x).id).trim() : "",
      port: typeof obj(x).port === "number" ? Number(obj(x).port) : undefined,
    }))
    .filter((x) => Boolean(x.id));
  if (!targets.length) throw new HttpError(400, "ValidationException", "Select at least one target.");

  if (body.action === "register") {
    const targetType =
      body.targetType === "instance" || body.targetType === "ip" || body.targetType === "lambda"
        ? (body.targetType as TargetType)
        : undefined;
    await registerTargets(t, { targetGroupArn: arn, targetType, targets });
    return new Response(null, { status: 204 });
  }
  if (body.action === "deregister") {
    await deregisterTargets(t, { targetGroupArn: arn, targets });
    return new Response(null, { status: 204 });
  }
  throw new HttpError(400, "ValidationException", "Unsupported target group action.");
});

export const DELETE = route(async (request) => {
  await deleteTargetGroup(targetOf(request), arnQuery(request));
  return new Response(null, { status: 204 });
});
