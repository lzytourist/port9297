import { readJson, route, targetOf } from "@/server/http";
import { createApiParam, obj } from "@/server/routes/apigw";
import { createApi, listApis } from "@/server/services/apigw";

export const GET = route(async (request) => Response.json({ apis: await listApis(targetOf(request)) }));

/** Body: `{ form }`, the Create API wizard. */
export const POST = route(async (request) => Response.json(await createApi(targetOf(request), createApiParam(obj(await readJson(request)).form)), { status: 201 }));
