import { readJson, route, targetOf } from "@/server/http";
import { imageDescriptionParam, imageNameParam, instanceIdParam, obj, tagsParam, volumesParam } from "@/server/routes/ec2";
import { createImage } from "@/server/services/ec2";

/** Create image. Body: `{ name, description, reboot, volumes, tags }`. */
export const POST = route(async (request) => {
  const v = obj(await readJson(request));
  return Response.json(
    await createImage(targetOf(request), instanceIdParam(request), {
      name: imageNameParam(v.name),
      description: imageDescriptionParam(v.description),
      reboot: v.reboot !== false,
      volumes: volumesParam(v.volumes),
      tags: tagsParam(v.tags),
    }),
  );
});
