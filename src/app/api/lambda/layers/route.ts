import { layerNameError, RUNTIMES } from "@/lib/lambda";
import { HttpError, route, targetOf } from "@/server/http";
import { getLayerVersion, listLayers, publishLayer } from "@/server/services/lambda";

const MAX_ZIP = 50 * 1024 * 1024;

/** All layers, or one layer version's details with `?arn=`. */
export const GET = route(async (request) => {
  const arn = new URL(request.url).searchParams.get("arn");
  if (arn) return Response.json(await getLayerVersion(targetOf(request), arn));
  return Response.json({ layers: await listLayers(targetOf(request)) });
});

/** "Create layer": a multipart form with name, description, zip, runtimes, architectures, license. */
export const POST = route(async (request) => {
  const form = await request.formData();
  const name = String(form.get("name") ?? "");
  const problem = layerNameError(name);
  if (problem) throw new HttpError(400, "InvalidLayerName", problem);
  const zip = form.get("zip");
  if (!(zip instanceof File)) throw new HttpError(400, "NoFile", "Choose a .zip file.");
  if (zip.size > MAX_ZIP) throw new HttpError(400, "TooLarge", "The .zip file can be at most 50 MB.");
  const runtimes = form.getAll("runtime").map(String);
  if (runtimes.length > 15 || runtimes.some((r) => !RUNTIMES.some((x) => x.id === r))) {
    throw new HttpError(400, "InvalidRuntime", "Choose up to 15 supported runtimes.");
  }
  const architectures = form.getAll("architecture").map(String).filter((a) => a === "x86_64" || a === "arm64");
  const created = await publishLayer(targetOf(request), {
    name,
    description: String(form.get("description") ?? "").slice(0, 256),
    zip: new Uint8Array(await zip.arrayBuffer()),
    runtimes,
    architectures,
    license: String(form.get("license") ?? "").slice(0, 512),
  });
  return Response.json(created, { status: 201 });
});
