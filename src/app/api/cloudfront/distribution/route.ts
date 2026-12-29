import { PRICE_CLASSES, VIEWER_PROTOCOL_POLICIES, type CacheBehaviorItem, type PriceClass } from "@/lib/cloudfront";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import {
  allowedMethodsParam,
  errorPagesParam,
  functionAssociationsParam,
  obj,
  originInputParam,
  queryParam,
  tagsParam,
} from "@/server/routes/cloudfront";
import {
  createInvalidation,
  deleteDistribution,
  getDistribution,
  getDistributionMetrics,
  testDistributionEndpoint,
  updateDistribution,
} from "@/server/services/cloudfront";

const str = (v: unknown) => (typeof v === "string" ? v : "");

export const GET = route(async (request) => {
  const t = targetOf(request);
  const id = queryParam(request, "id", "a distribution ID");
  const url = new URL(request.url);
  if (url.searchParams.get("metrics") === "1") {
    return Response.json(await getDistributionMetrics(t, id));
  }
  return Response.json(await getDistribution(t, id));
});

export const PATCH = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const id = str(body.id).trim();
  if (!id) throw new HttpError(400, "ValidationException", "Specify a distribution ID.");

  const kind = str(body.kind);
  if (kind === "toggle-enabled") {
    await updateDistribution(t, { id, kind: "toggle-enabled", enabled: body.enabled === true });
    return Response.json({ ok: true });
  }
  if (kind === "general") {
    const pc = str(body.priceClass);
    const priceClass: PriceClass = (PRICE_CLASSES as readonly string[]).includes(pc)
      ? (pc as PriceClass)
      : "PriceClass_All";
    const aliases = (Array.isArray(body.aliases) ? body.aliases : [])
      .filter((s): s is string => typeof s === "string")
      .map((s) => s.trim())
      .filter(Boolean);
    await updateDistribution(t, {
      id,
      kind: "general",
      comment: str(body.comment),
      defaultRootObject: str(body.defaultRootObject).trim(),
      priceClass,
      aliases,
      acmCertificateArn: str(body.acmCertificateArn).trim() || undefined,
    });
    return Response.json({ ok: true });
  }
  if (kind === "add-origin") {
    await updateDistribution(t, { id, kind: "add-origin", origin: originInputParam(body.origin) });
    return Response.json({ ok: true });
  }
  if (kind === "remove-origin") {
    const originId = str(body.originId).trim();
    if (!originId) throw new HttpError(400, "ValidationException", "Specify an origin ID.");
    await updateDistribution(t, { id, kind: "remove-origin", originId });
    return Response.json({ ok: true });
  }
  if (kind === "save-default-behavior") {
    const b = obj(body.behavior);
    const vp = str(b.viewerProtocolPolicy);
    await updateDistribution(t, {
      id,
      kind: "save-default-behavior",
      behavior: {
        targetOriginId: str(b.targetOriginId).trim(),
        viewerProtocolPolicy: (VIEWER_PROTOCOL_POLICIES as readonly string[]).includes(vp) ? vp : "allow-all",
        allowedMethods: allowedMethodsParam(b.allowedMethods),
        cachePolicyId: str(b.cachePolicyId).trim() || undefined,
        compress: b.compress !== false,
        functionAssociations: functionAssociationsParam(b.functionAssociations),
      },
    });
    return Response.json({ ok: true });
  }
  if (kind === "save-behaviors") {
    const list = (Array.isArray(body.behaviors) ? body.behaviors : []).map((raw): CacheBehaviorItem => {
      const b = obj(raw);
      const vp = str(b.viewerProtocolPolicy);
      return {
        pathPattern: str(b.pathPattern).trim() || "*",
        targetOriginId: str(b.targetOriginId).trim(),
        viewerProtocolPolicy: (VIEWER_PROTOCOL_POLICIES as readonly string[]).includes(vp) ? vp : "allow-all",
        allowedMethods: allowedMethodsParam(b.allowedMethods),
        cachePolicyId: str(b.cachePolicyId).trim() || undefined,
        compress: b.compress !== false,
        functionAssociations: functionAssociationsParam(b.functionAssociations),
      };
    });
    await updateDistribution(t, { id, kind: "save-behaviors", behaviors: list });
    return Response.json({ ok: true });
  }
  if (kind === "save-error-pages") {
    await updateDistribution(t, { id, kind: "save-error-pages", errorPages: errorPagesParam(body.errorPages) });
    return Response.json({ ok: true });
  }
  if (kind === "apply-oac-policy") {
    const bucketName = str(body.bucketName).trim();
    if (!bucketName) throw new HttpError(400, "ValidationException", "Specify an S3 bucket name.");
    await updateDistribution(t, { id, kind: "apply-oac-policy", bucketName });
    return Response.json({ ok: true });
  }
  if (kind === "tags") {
    await updateDistribution(t, { id, kind: "tags", tags: tagsParam(body.tags) });
    return Response.json({ ok: true });
  }
  if (kind === "invalidate") {
    const paths = (Array.isArray(body.paths) ? body.paths : []).filter((s): s is string => typeof s === "string");
    return Response.json(await createInvalidation(t, id, paths), { status: 201 });
  }
  if (kind === "test-edge") {
    return Response.json(
      await testDistributionEndpoint(t, {
        distributionId: id,
        method: str(body.method) || "GET",
        path: str(body.path) || "/",
        hostHeader: str(body.hostHeader).trim() || undefined,
      }),
    );
  }
  throw new HttpError(400, "ValidationException", "Unknown distribution update action.");
});

export const DELETE = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const id = str(body.id).trim();
  if (!id) throw new HttpError(400, "ValidationException", "Specify a distribution ID.");
  await deleteDistribution(t, { id, forceDisable: body.forceDisable !== false });
  return Response.json({ ok: true });
});
