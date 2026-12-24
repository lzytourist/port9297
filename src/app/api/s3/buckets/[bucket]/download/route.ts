import { HttpError, PORT_HEADER, REGION_HEADER, route, targetOf } from "@/server/http";
import { bucketParam, requiredQuery } from "@/server/services/params";
import { getObject } from "@/server/services/s3";

/**
 * Streams an object: `?key=…&versionId=…&port=…&region=…`; `&inline=1` opens it in the browser ("Open").
 * Port and region come in the query because a plain link can't send headers.
 */
export const GET = route(async (request, { params }: RouteContext<"/api/s3/buckets/[bucket]/download">) => {
  const url = new URL(request.url);
  const bucket = bucketParam((await params).bucket);
  const key = requiredQuery(url, "key");
  const headers = new Headers(request.headers);
  if (url.searchParams.get("port")) headers.set(PORT_HEADER, url.searchParams.get("port")!);
  if (url.searchParams.get("region")) headers.set(REGION_HEADER, url.searchParams.get("region")!);

  const object = await getObject(
    targetOf(new Request(request.url, { headers })),
    bucket,
    key,
    url.searchParams.get("versionId") ?? undefined,
  );
  const inline = url.searchParams.get("inline") === "1";
  const body = object.body as { transformToWebStream?: () => ReadableStream } | undefined;
  if (!body?.transformToWebStream) throw new HttpError(502, "NoBody", "The emulator returned no file contents.");

  const fileName = key.split("/").pop() || "download";
  return new Response(body.transformToWebStream(), {
    headers: {
      "content-type": object.contentType ?? "application/octet-stream",
      ...(object.contentLength !== undefined ? { "content-length": String(object.contentLength) } : {}),
      "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      // Opened objects run nothing: they are shown in a sandbox.
      ...(inline ? { "content-security-policy": "sandbox" } : {}),
      "x-content-type-options": "nosniff",
    },
  });
});
