import { route, targetOf } from "@/server/http";
import { idParam } from "@/server/routes/vpc";
import { vpcDependencies } from "@/server/services/vpc";

/** For the Delete VPC dialog: what blocks deletion, and what gets deleted with the VPC. */
export const GET = route(async (request) => Response.json(await vpcDependencies(targetOf(request), idParam(request, "vpc"))));
