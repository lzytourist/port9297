import { HttpError, readJson, route, targetOf } from "@/server/http";
import type { TgProtocol } from "@/lib/elb-asg";
import { arnQuery, createRuleParam, obj, parseActionParam, parseConditionsParam } from "@/server/routes/elb-asg";
import {
  createListener,
  createListenerRule,
  deleteListener,
  deleteListenerRule,
  listListenerRules,
  listListeners,
  modifyListener,
  modifyListenerRule,
} from "@/server/services/elb";

export const GET = route(async (request) => {
  const t = targetOf(request);
  const params = new URL(request.url).searchParams;
  if (params.get("listenerArn")) {
    return Response.json({ rules: await listListenerRules(t, arnQuery(request, "listenerArn")) });
  }
  return Response.json({ listeners: await listListeners(t, arnQuery(request, "loadBalancerArn")) });
});

export const POST = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  if (body.kind === "rule") {
    return Response.json(await createListenerRule(t, createRuleParam(body)), { status: 201 });
  }
  const loadBalancerArn = typeof body.loadBalancerArn === "string" ? body.loadBalancerArn.trim() : "";
  if (!loadBalancerArn.startsWith("arn:aws:elasticloadbalancing:")) throw new HttpError(400, "ValidationException", "Specify loadBalancerArn.");
  const port = Number(body.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new HttpError(400, "ValidationException", "Port must be between 1 and 65535.");
  const protocol = (typeof body.protocol === "string" ? body.protocol : "HTTP") as TgProtocol;
  return Response.json(
    await createListener(t, { loadBalancerArn, protocol, port, defaultAction: parseActionParam(body.defaultAction) }),
    { status: 201 },
  );
});

export const PATCH = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  if (body.kind === "rule") {
    const ruleArn = typeof body.ruleArn === "string" ? body.ruleArn.trim() : "";
    if (!ruleArn.startsWith("arn:aws:elasticloadbalancing:")) throw new HttpError(400, "ValidationException", "Specify ruleArn.");
    const conditions = parseConditionsParam(body.conditions);
    if (!conditions.length) throw new HttpError(400, "ValidationException", "Add at least one rule condition.");
    await modifyListenerRule(t, { ruleArn, conditions, action: parseActionParam(body.action) });
    return new Response(null, { status: 204 });
  }
  const listenerArn = typeof body.listenerArn === "string" ? body.listenerArn.trim() : "";
  if (!listenerArn.startsWith("arn:aws:elasticloadbalancing:")) throw new HttpError(400, "ValidationException", "Specify listenerArn.");
  const port = typeof body.port === "number" ? body.port : undefined;
  const protocol = typeof body.protocol === "string" ? (body.protocol as TgProtocol) : undefined;
  await modifyListener(t, { listenerArn, port, protocol, defaultAction: parseActionParam(body.defaultAction) });
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  const t = targetOf(request);
  const params = new URL(request.url).searchParams;
  const arn = arnQuery(request);
  if (params.get("kind") === "rule") await deleteListenerRule(t, arn);
  else await deleteListener(t, arn);
  return new Response(null, { status: 204 });
});
