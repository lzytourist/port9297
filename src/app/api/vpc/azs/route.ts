import { route, targetOf } from "@/server/http";
import { availabilityZones } from "@/server/services/vpc";

export const GET = route(async (request) => Response.json({ azs: await availabilityZones(targetOf(request)) }));
