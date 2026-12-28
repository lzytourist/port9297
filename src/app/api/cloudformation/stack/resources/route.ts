import { route, targetOf } from "@/server/http";
import { stackIdQuery } from "@/server/routes/cloudformation";
import { listStackResources } from "@/server/services/cloudformation";

export const GET = route(async (request) => Response.json({ resources: await listStackResources(targetOf(request), stackIdQuery(request)) }));
