import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj, parseLaunchTemplateData } from "@/server/routes/elb-asg";
import {
  createLaunchTemplateVersion,
  deleteLaunchTemplate,
  getLaunchTemplate,
  launchFromTemplate,
  setDefaultLaunchTemplateVersion,
} from "@/server/services/autoscaling";

function ltIdQuery(request: Request): string {
  const id = new URL(request.url).searchParams.get("id")?.trim() ?? "";
  if (!/^lt-[0-9a-f]+$/i.test(id)) throw new HttpError(400, "ValidationException", "Specify a valid launch template ID.");
  return id;
}

export const GET = route(async (request) => Response.json(await getLaunchTemplate(targetOf(request), ltIdQuery(request))));

export const POST = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const id = typeof body.id === "string" && /^lt-[0-9a-f]+$/i.test(body.id) ? body.id : ltIdQuery(request);

  if (body.action === "create-version") {
    return Response.json(
      await createLaunchTemplateVersion(t, {
        id,
        sourceVersion: typeof body.sourceVersion === "string" ? body.sourceVersion : undefined,
        versionDescription: typeof body.versionDescription === "string" ? body.versionDescription.trim() || undefined : undefined,
        data: parseLaunchTemplateData(body.data),
        setDefault: body.setDefault === true,
      }),
      { status: 201 },
    );
  }
  if (body.action === "set-default") {
    const version = String(body.version ?? "").trim();
    if (!version) throw new HttpError(400, "ValidationException", "Specify a version number.");
    await setDefaultLaunchTemplateVersion(t, { id, version });
    return new Response(null, { status: 204 });
  }
  if (body.action === "launch") {
    const version = String(body.version ?? "$Default").trim() || "$Default";
    const count = Math.max(1, Math.min(20, Math.round(Number(body.count ?? 1))));
    const subnetId = typeof body.subnetId === "string" ? body.subnetId.trim() || undefined : undefined;
    return Response.json(await launchFromTemplate(t, { id, version, count, subnetId }), { status: 201 });
  }
  throw new HttpError(400, "ValidationException", "Unsupported launch template action.");
});

export const DELETE = route(async (request) => {
  await deleteLaunchTemplate(targetOf(request), ltIdQuery(request));
  return new Response(null, { status: 204 });
});
