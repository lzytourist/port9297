import { HttpError, PORT_HEADER, readJson, REGION_HEADER, route, targetOf } from "@/server/http";
import { deployFiles, deployFromS3, deployZip, exportCode, functionParam, qualifierParam } from "@/server/services/lambda";

const MAX_ZIP = 50 * 1024 * 1024; // Lambda's limit for direct .zip uploads

/**
 * Deploys new code. Either JSON `{ files: { "index.mjs": "…" } }` with edited text files,
 * a multipart form with a `.zip` in the `zip` field, or JSON `{ s3Link }` for "Amazon S3 location".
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

  const { files, s3Link } = await readJson<{ files?: unknown; s3Link?: unknown }>(request);
  if (typeof s3Link === "string") {
    await deployFromS3(target, name, s3Link.trim());
    return new Response(null, { status: 204 });
  }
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

/**
 * "Download function code .zip": the deployed package of the function or a version,
 * `?qualifier=…&port=…&region=…`. Port and region come in the query because a plain link can't send headers.
 */
export const GET = route(async (request, { params }: RouteContext<"/api/lambda/functions/[name]/code">) => {
  const name = functionParam((await params).name);
  const url = new URL(request.url);
  const qualifier = qualifierParam(url.searchParams.get("qualifier"));
  const headers = new Headers(request.headers);
  if (url.searchParams.get("port")) headers.set(PORT_HEADER, url.searchParams.get("port")!);
  if (url.searchParams.get("region")) headers.set(REGION_HEADER, url.searchParams.get("region")!);
  const zip = await exportCode(targetOf(new Request(request.url, { headers })), name, qualifier);
  return new Response(zip as unknown as BodyInit, {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${name}${qualifier ? `-${qualifier}` : ""}.zip"`,
    },
  });
});
