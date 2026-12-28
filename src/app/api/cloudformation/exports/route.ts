import { route, targetOf } from "@/server/http";
import { listExports } from "@/server/services/cloudformation";

export const GET = route(async (request) => Response.json({ exports: await listExports(targetOf(request)) }));
