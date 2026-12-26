import { route, targetOf } from "@/server/http";
import { listInstanceProfiles } from "@/server/services/iam";

/** IAM instance profiles, for "IAM instance profile" and Modify IAM role. */
export const GET = route(async (request) => Response.json({ profiles: await listInstanceProfiles(targetOf(request)) }));
