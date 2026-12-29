import { readJson, route, targetOf } from "@/server/http";
import { createRepositoryParam } from "@/server/routes/containers";
import { createRepository, listRepositories } from "@/server/services/ecr";

export const GET = route(async (request) =>
  Response.json({ repositories: await listRepositories(targetOf(request)) }),
);

export const POST = route(async (request) => {
  const body = await readJson<unknown>(request);
  return Response.json(await createRepository(targetOf(request), createRepositoryParam(body)), { status: 201 });
});
