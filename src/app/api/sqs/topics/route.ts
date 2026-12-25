import { route, targetOf } from "@/server/http";
import { listTopics } from "@/server/services/lambda-extras";

/** SNS topics, for "Subscribe to Amazon SNS topic". */
export const GET = route(async (request) => Response.json({ topics: await listTopics(targetOf(request)) }));
