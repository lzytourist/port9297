import { HttpError, route, targetOf } from "@/server/http";
import { publicParameters, publicServices } from "@/server/services/ssm";

/** The services with public parameters, or `?service=` for one service's parameters. */
export const GET = route(async (request) => {
  const t = targetOf(request);
  const service = new URL(request.url).searchParams.get("service");
  if (!service) return Response.json({ services: await publicServices(t) });
  if (!/^[A-Za-z0-9_.-]+$/.test(service)) throw new HttpError(400, "ValidationException", "Choose a service.");
  return Response.json({ parameters: await publicParameters(t, service) });
});
