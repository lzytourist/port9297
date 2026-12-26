import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj } from "@/server/routes/cloudwatch";
import { createSubscription, createTopic } from "@/server/services/sns";
import { defaultSubscriptionForm, topicNameError } from "@/lib/sns";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The alarm wizard's "Create new topic": a standard topic with an email subscription for each
 * endpoint. Body: `{ name, emails }`. Returns `{ arn }`.
 */
export const POST = route(async (request) => {
  const b = obj(await readJson(request));
  const name = typeof b.name === "string" ? b.name : "";
  const emails = (Array.isArray(b.emails) ? b.emails : []).filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean);
  const problem = topicNameError(name, "standard") ?? (emails.length ? null : "Enter at least one email endpoint.") ?? (emails.find((e) => !EMAIL.test(e)) ? `${emails.find((e) => !EMAIL.test(e))} isn't a valid email address.` : null);
  if (problem) throw new HttpError(400, "ValidationError", problem);
  const t = targetOf(request);
  const { arn } = await createTopic(t, { name, attributes: {}, tags: [] });
  for (const email of emails) await createSubscription(t, { ...defaultSubscriptionForm(arn), protocol: "email", endpoint: email }, {});
  return Response.json({ arn }, { status: 201 });
});
