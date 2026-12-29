import { readJson, route, targetOf } from "@/server/http";
import { createDistributionParam } from "@/server/routes/cloudfront";
import { listCertificates } from "@/server/services/acm";
import {
  createDistribution,
  listCachePolicies,
  listDistributions,
  listFunctions,
  listOriginAccessControls,
} from "@/server/services/cloudfront";
import { listLoadBalancers } from "@/server/services/elb";
import { listBuckets } from "@/server/services/s3";

export const GET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  if (url.searchParams.get("options") === "1") {
    const [buckets, loadBalancers, certificates, originAccessControls, cachePolicies, functions] = await Promise.all([
      listBuckets(t).catch(() => []),
      listLoadBalancers(t).catch(() => []),
      listCertificates(t).catch(() => []),
      listOriginAccessControls(t).catch(() => []),
      listCachePolicies(t).catch(() => []),
      listFunctions(t).catch(() => []),
    ]);
    return Response.json({
      buckets: buckets.map((b) => ({ name: b.name })),
      loadBalancers: loadBalancers
        .filter((lb) => lb.type === "application" && Boolean(lb.dnsName))
        .map((lb) => ({ name: lb.name, dnsName: lb.dnsName, arn: lb.arn })),
      certificates: certificates.map((c) => ({
        arn: c.arn,
        domainName: c.domainName,
        status: c.status,
      })),
      originAccessControls,
      cachePolicies,
      functions,
    });
  }
  return Response.json(await listDistributions(t));
});

export const POST = route(async (request) => {
  const t = targetOf(request);
  const body = await readJson<unknown>(request);
  return Response.json(await createDistribution(t, createDistributionParam(body)), { status: 201 });
});
