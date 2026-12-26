import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj, tagsParam } from "@/server/routes/cloudwatch";
import { setResourceTags } from "@/server/services/cloudwatch";

/** Manage tags of an alarm, mute rule, metric stream or insight rule. Body: `{ arn, tags }`. */
export const PUT = route(async (request) => {
  const b = obj(await readJson(request));
  if (typeof b.arn !== "string" || !b.arn.startsWith("arn:aws:cloudwatch:")) throw new HttpError(400, "ValidationError", "Choose a CloudWatch resource.");
  await setResourceTags(targetOf(request), b.arn, tagsParam(b.tags));
  return new Response(null, { status: 204 });
});
