import { readJson, route, targetOf } from "@/server/http";
import { createQuerySecretParam, executeSqlParam, obj } from "@/server/routes/rds";
import { createQuerySecret, executeSql, listQueryTargets } from "@/server/services/rds-extras";

export const GET = route(async (request) => Response.json(await listQueryTargets(targetOf(request))));

export const POST = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  if (body.action === "create-secret") {
    return Response.json(await createQuerySecret(t, createQuerySecretParam(body)), { status: 201 });
  }
  return Response.json(await executeSql(t, executeSqlParam(body)));
});
