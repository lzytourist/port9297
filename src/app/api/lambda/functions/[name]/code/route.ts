import { HttpError, readJson, route, targetOf } from "@/server/http";
import { deployFiles, deployZip, functionParam } from "@/server/services/lambda";

const MAX_ZIP = 50 * 1024 * 1024; // Lambda's limit for direct .zip uploads

/**
 * Deploys new code. Either JSON `{ files: { "index.mjs": "…" } }` with edited text files,
 * or a multipart form with a `.zip` in the `zip` field.
 */
export const PUT = route(async (request, { params }: RouteContext<"/api/lambda/functions/[name]/code">) => {
  const name = functionParam((await params).name);
  const target = targetOf(request);

  if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
    const form = await request.formData();
    const zip = form.get("zip");
    if (!(zip instanceof File)) throw new HttpError(400, "NoFile", "Choose a .zip file.");
    if (zip.size > MAX_ZIP) throw new HttpError(400, "TooLarge", "The .zip file can be at most 50 MB.");
    await deployZip(target, name, new Uint8Array(await zip.arrayBuffer()));
    return new Response(null, { status: 204 });
  }

  const { files } = await readJson<{ files?: unknown }>(request);
  if (!files || typeof files !== "object" || Array.isArray(files)) {
    throw new HttpError(400, "InvalidParameter", "Send the files as { path: content }.");
  }
  for (const [path, content] of Object.entries(files)) {
    if (typeof content !== "string" || !path || path.startsWith("/") || path.split("/").includes("..")) {
      throw new HttpError(400, "InvalidParameter", `Invalid file "${path}".`);
    }
  }
  await deployFiles(target, name, files as Record<string, string>);
  return new Response(null, { status: 204 });
});
