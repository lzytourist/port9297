import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj, pushSampleImageParam, queryParam, updateRepositoryParam } from "@/server/routes/containers";
import { deleteImages, deleteRepository, getRepository, pushSampleImage, updateRepository } from "@/server/services/ecr";

export const GET = route(async (request) =>
  Response.json(await getRepository(targetOf(request), queryParam(request, "name", "repository name"))),
);

export const PATCH = route(async (request) => {
  const body = await readJson<unknown>(request);
  const qName = new URL(request.url).searchParams.get("name")?.trim() || undefined;
  await updateRepository(targetOf(request), updateRepositoryParam(body, qName));
  return new Response(null, { status: 204 });
});

export const POST = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const qName = new URL(request.url).searchParams.get("name")?.trim() || undefined;

  if (body.action === "push-sample") {
    return Response.json(await pushSampleImage(t, pushSampleImageParam(body, qName)), { status: 201 });
  }
  if (body.action === "delete-images") {
    const repositoryName = (typeof body.name === "string" && body.name.trim()) || qName || "";
    if (!repositoryName) throw new HttpError(400, "ValidationException", "Specify a repository name.");
    const imageIds = (Array.isArray(body.imageIds) ? body.imageIds : [])
      .map((x) => {
        const r = obj(x);
        return {
          ...(typeof r.imageDigest === "string" && r.imageDigest ? { imageDigest: r.imageDigest } : {}),
          ...(typeof r.imageTag === "string" && r.imageTag ? { imageTag: r.imageTag } : {}),
        };
      })
      .filter((x) => Boolean(x.imageDigest || x.imageTag));
    if (!imageIds.length) throw new HttpError(400, "ValidationException", "Select at least one image to delete.");
    await deleteImages(t, { repositoryName, imageIds });
    return new Response(null, { status: 204 });
  }
  throw new HttpError(400, "ValidationException", "Unsupported ECR repository action.");
});

export const DELETE = route(async (request) => {
  const name = queryParam(request, "name", "repository name");
  const force = new URL(request.url).searchParams.get("force") !== "false";
  await deleteRepository(targetOf(request), { name, force });
  return new Response(null, { status: 204 });
});
