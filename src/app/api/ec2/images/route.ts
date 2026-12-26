import { route, targetOf } from "@/server/http";
import { listImages } from "@/server/services/ec2";

/** `?owner=self` (Owned by me, the default) or `?owner=public` (Public images). */
export const GET = route(async (request) => {
  const owner = new URL(request.url).searchParams.get("owner") === "public" ? "public" : "self";
  return Response.json({ images: await listImages(targetOf(request), owner) });
});
