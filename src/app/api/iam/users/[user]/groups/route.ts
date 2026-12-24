import { readJson, route, targetOf } from "@/server/http";
import { iamNameParam, iamNamesParam, setMembership } from "@/server/services/iam";

type Context = RouteContext<"/api/iam/users/[user]/groups">;

const change = (add: boolean) =>
  route(async (request, { params }: Context) => {
    const user = iamNameParam((await params).user);
    const { groups } = await readJson<{ groups?: unknown }>(request);
    await setMembership(targetOf(request), iamNamesParam(groups, 128).map((group) => ({ group, user })), add);
    return new Response(null, { status: 204 });
  });

/** Adds the user to `{ groups }`. */
export const POST = change(true);
/** Removes the user from `{ groups }`. */
export const DELETE = change(false);
