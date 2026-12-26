import { route, targetOf } from "@/server/http";
import { imageIdParam } from "@/server/routes/ec2";
import { deregisterImage, getImage } from "@/server/services/ec2";

export const GET = route(async (request) => Response.json(await getImage(targetOf(request), imageIdParam(request))));

/** Deregister AMI. `?id=&deleteSnapshots=1` also deletes its snapshots. */
export const DELETE = route(async (request) => {
  const deleteSnapshots = new URL(request.url).searchParams.get("deleteSnapshots") === "1";
  await deregisterImage(targetOf(request), imageIdParam(request), deleteSnapshots);
  return new Response(null, { status: 204 });
});
