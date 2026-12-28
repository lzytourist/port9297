import { HttpError, readJson, route, targetOf } from "@/server/http";
import { arnQuery, obj, tagsParam } from "@/server/routes/elb-asg";
import { deleteLoadBalancer, getLoadBalancer, modifyLoadBalancer, testAlbEndpoint, updateElbTags } from "@/server/services/elb";

export const GET = route(async (request) => Response.json(await getLoadBalancer(targetOf(request), arnQuery(request))));

export const PATCH = route(async (request) => {
  const body = obj(await readJson<unknown>(request));
  const arn = typeof body.arn === "string" && body.arn.startsWith("arn:aws:elasticloadbalancing:") ? body.arn : arnQuery(request);
  const attributes = Array.isArray(body.attributes)
    ? body.attributes
        .map((a) => ({ key: String(obj(a).key ?? ""), value: String(obj(a).value ?? "") }))
        .filter((a) => Boolean(a.key))
    : undefined;
  const securityGroupIds = Array.isArray(body.securityGroupIds)
    ? body.securityGroupIds.filter((x): x is string => typeof x === "string")
    : undefined;
  const subnetIds = Array.isArray(body.subnetIds)
    ? body.subnetIds.filter((x): x is string => typeof x === "string")
    : undefined;
  await modifyLoadBalancer(targetOf(request), { arn, attributes, securityGroupIds, subnetIds });
  return new Response(null, { status: 204 });
});

export const POST = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const arn = typeof body.arn === "string" && body.arn.startsWith("arn:aws:elasticloadbalancing:") ? body.arn : arnQuery(request);
  if (body.action === "test") {
    return Response.json(
      await testAlbEndpoint(t, {
        loadBalancerArn: arn,
        method: typeof body.method === "string" ? body.method : "GET",
        path: typeof body.path === "string" ? body.path : "/",
        hostHeader: typeof body.hostHeader === "string" ? body.hostHeader : undefined,
        body: typeof body.body === "string" ? body.body : undefined,
      }),
    );
  }
  if (body.action === "tags") {
    await updateElbTags(t, arn, tagsParam(body.tags));
    return new Response(null, { status: 204 });
  }
  throw new HttpError(400, "ValidationException", "Unsupported load balancer action.");
});

export const DELETE = route(async (request) => {
  await deleteLoadBalancer(targetOf(request), arnQuery(request));
  return new Response(null, { status: 204 });
});
