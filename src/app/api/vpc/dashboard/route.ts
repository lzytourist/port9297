import { route, targetOf } from "@/server/http";
import { vpcCounts } from "@/server/services/vpc";

export const GET = route(async (request) => Response.json(await vpcCounts(targetOf(request))));
