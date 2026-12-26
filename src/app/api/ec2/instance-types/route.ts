import { route, targetOf } from "@/server/http";
import { listInstanceTypes } from "@/server/services/ec2";

export const GET = route(async (request) => Response.json({ types: await listInstanceTypes(targetOf(request)) }));
