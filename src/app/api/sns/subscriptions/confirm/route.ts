import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj } from "@/server/routes/sns";
import { confirmSubscription } from "@/server/services/sns";
import { parseConfirmationUrl } from "@/lib/sns";

/** Body: `{ url }`, the confirmation link from the confirmation message. */
export const POST = route(async (request) => {
  const url = obj(await readJson(request)).url;
  const parsed = typeof url === "string" ? parseConfirmationUrl(url) : null;
  if (!parsed) throw new HttpError(400, "InvalidParameter", "Enter the confirmation URL from the confirmation message: it has a TopicArn and a Token.");
  return Response.json(await confirmSubscription(targetOf(request), parsed.topicArn, parsed.token));
});
