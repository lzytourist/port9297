import { route, targetOf } from "@/server/http";
import { instanceIdParam } from "@/server/routes/ec2";
import { systemLog } from "@/server/services/ec2";

/** Get system log: the instance's console output. */
export const GET = route(async (request) => Response.json(await systemLog(targetOf(request), instanceIdParam(request))));
