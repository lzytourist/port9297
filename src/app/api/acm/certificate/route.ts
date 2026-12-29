import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj, queryParam, tagsParam } from "@/server/routes/acm";
import {
  createValidationRecordsInRoute53,
  deleteCertificate,
  getCertificate,
  updateCertificateTags,
  updateTransparencyLogging,
} from "@/server/services/acm";

export const GET = route(async (request) => {
  const t = targetOf(request);
  const arn = queryParam(request, "arn", "a certificate ARN");
  return Response.json(await getCertificate(t, arn));
});

export const PATCH = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const arn = typeof body.arn === "string" ? body.arn.trim() : "";
  if (!arn) throw new HttpError(400, "ValidationException", "Specify a certificate ARN.");

  if (body.kind === "validate-route53") {
    return Response.json(await createValidationRecordsInRoute53(t, arn));
  }
  if (body.kind === "tags") {
    await updateCertificateTags(t, arn, tagsParam(body.tags));
    return Response.json({ ok: true });
  }
  if (body.kind === "transparency") {
    await updateTransparencyLogging(t, arn, body.enabled === true);
    return Response.json({ ok: true });
  }
  throw new HttpError(400, "ValidationException", "Unknown certificate update action.");
});

export const DELETE = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const arn = typeof body.arn === "string" ? body.arn.trim() : "";
  if (!arn) throw new HttpError(400, "ValidationException", "Specify a certificate ARN.");
  await deleteCertificate(t, arn);
  return Response.json({ ok: true });
});
