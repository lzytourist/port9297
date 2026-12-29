import { readJson, route, targetOf } from "@/server/http";
import { importCertParam, obj, requestCertParam } from "@/server/routes/acm";
import {
  generateSelfSignedPem,
  importCertificate,
  listCertificates,
  requestCertificate,
} from "@/server/services/acm";

export const GET = route(async (request) => {
  const t = targetOf(request);
  return Response.json(await listCertificates(t));
});

export const POST = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const action = typeof body.action === "string" ? body.action : "request";

  if (action === "generate-self-signed") {
    const domain = typeof body.domainName === "string" ? body.domainName.trim() : "app.local";
    return Response.json(generateSelfSignedPem(domain));
  }

  if (action === "import") {
    return Response.json(await importCertificate(t, importCertParam(body)), { status: 201 });
  }

  return Response.json(await requestCertificate(t, requestCertParam(body)), { status: 201 });
});
