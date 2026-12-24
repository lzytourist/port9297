import { layerNameError } from "@/lib/lambda";
import { HttpError, route, targetOf } from "@/server/http";
import { deleteLayerVersion, listLayerVersions } from "@/server/services/lambda";

type Context = RouteContext<"/api/lambda/layers/[layer]">;

const layerParam = (value: string) => {
  if (layerNameError(value)) throw new HttpError(400, "InvalidLayerName", `"${value}" is not a valid layer name.`);
  return value;
};

export const GET = route(async (request, { params }: Context) => {
  const layer = layerParam((await params).layer);
  return Response.json({ versions: await listLayerVersions(targetOf(request), layer) });
});

/** Deletes one version: `?version=`. */
export const DELETE = route(async (request, { params }: Context) => {
  const layer = layerParam((await params).layer);
  const version = Number(new URL(request.url).searchParams.get("version"));
  if (!Number.isInteger(version) || version < 1) throw new HttpError(400, "InvalidVersion", "Choose a version.");
  await deleteLayerVersion(targetOf(request), layer, version);
  return new Response(null, { status: 204 });
});
