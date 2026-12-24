import { HttpError, route, targetOf } from "@/server/http";
import { lastAccessed } from "@/server/services/iam";

/** `?arn=` of a user, group, role or policy. */
export const GET = route(async (request) => {
  const arn = new URL(request.url).searchParams.get("arn") ?? "";
  if (!/^arn:aws:iam::(aws|\d{12}):(user|group|role|policy)\/[\w+=,.@/-]{1,512}$/.test(arn)) {
    throw new HttpError(400, "InvalidArn", "Invalid IAM ARN.");
  }
  return Response.json(await lastAccessed(targetOf(request), arn));
});
