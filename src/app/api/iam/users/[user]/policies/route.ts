import { readJson, route, targetOf } from "@/server/http";
import { iamNameParam, policyArnParam, setPolicyAttachment } from "@/server/services/iam";

type Context = RouteContext<"/api/iam/users/[user]/policies">;

async function change(request: Request, { params }: Context, attach: boolean) {
  const { policyArn } = await readJson<{ policyArn?: unknown }>(request);
  await setPolicyAttachment(targetOf(request), "user", iamNameParam((await params).user), policyArnParam(policyArn), attach);
  return new Response(null, { status: 204 });
}

/** Attaches a managed policy. Body: `{ policyArn }`. */
export const POST = route((request, context: Context) => change(request, context, true));

/** Detaches a managed policy. Body: `{ policyArn }`. */
export const DELETE = route((request, context: Context) => change(request, context, false));
