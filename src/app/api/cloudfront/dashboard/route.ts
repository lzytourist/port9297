import { route, targetOf } from "@/server/http";
import { listCertificates } from "@/server/services/acm";
import {
  listDistributions,
  listFunctions,
  listOriginAccessControls,
} from "@/server/services/cloudfront";

export const GET = route(async (request) => {
  const t = targetOf(request);
  const [distributions, functions, originAccessControls, certificates] = await Promise.all([
    listDistributions(t).catch(() => []),
    listFunctions(t).catch(() => []),
    listOriginAccessControls(t).catch(() => []),
    listCertificates(t).catch(() => []),
  ]);

  return Response.json({
    counts: {
      distributions: distributions.length,
      enabledDistributions: distributions.filter((d) => d.enabled).length,
      functions: functions.length,
      originAccessControls: originAccessControls.length,
      issuedCertificates: certificates.filter((c) => c.status === "ISSUED").length,
    },
    distributions: distributions.slice(0, 10),
    functions: functions.slice(0, 10),
  });
});
