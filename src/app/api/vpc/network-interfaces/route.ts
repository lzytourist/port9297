import { route, targetOf } from "@/server/http";
import { listNetworkInterfaces } from "@/server/services/vpc";

export const GET = route(async (request) => Response.json({ networkInterfaces: await listNetworkInterfaces(targetOf(request)) }));
