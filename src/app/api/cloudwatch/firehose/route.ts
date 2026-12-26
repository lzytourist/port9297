import { route, targetOf } from "@/server/http";
import { listFirehoseStreams } from "@/server/services/cloudwatch";

export const GET = route(async (request) => Response.json({ streams: await listFirehoseStreams(targetOf(request)) }));
