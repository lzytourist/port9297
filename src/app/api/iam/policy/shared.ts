import { policyArnParam } from "@/server/services/iam";

// Policy ARNs contain slashes, so they travel as ?arn= rather than in the path.
export const arnOf = (request: Request) => policyArnParam(new URL(request.url).searchParams.get("arn"));
