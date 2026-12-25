import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj } from "@/server/routes/sns";
import { requestConfirmation } from "@/server/services/sns";
import { endpointError, PROTOCOLS } from "@/lib/sns";

/** Body: `{ topicArn, protocol, endpoint }` of a subscription that's pending confirmation. */
export const POST = route(async (request) => {
  const v = obj(await readJson(request));
  const [topicArn, protocol, endpoint] = [v.topicArn, v.protocol, v.endpoint].map((x) => (typeof x === "string" ? x : ""));
  if (!topicArn.startsWith("arn:aws:sns:") || !PROTOCOLS.some((p) => p.value === protocol) || endpointError(protocol, endpoint))
    throw new HttpError(400, "InvalidParameter", "Choose a subscription that's pending confirmation.");
  await requestConfirmation(targetOf(request), { topicArn, protocol, endpoint });
  return new Response(null, { status: 204 });
});
