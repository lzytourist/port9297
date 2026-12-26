import { route, targetOf } from "@/server/http";
import { resourceCounts } from "@/server/services/ec2";

export const GET = route(async (request) => Response.json(await resourceCounts(targetOf(request))));
