import { readJson, route, targetOf } from "@/server/http";
import { iamNameParam, iamNamesParam, setMembership } from "@/server/services/iam";

type Context = RouteContext<"/api/iam/groups/[group]/users">;

const change = (add: boolean) =>
  route(async (request, { params }: Context) => {
    const group = iamNameParam((await params).group, 128);
    const { userNames } = await readJson<{ userNames?: unknown }>(request);
    await setMembership(targetOf(request), iamNamesParam(userNames).map((user) => ({ group, user })), add);
    return new Response(null, { status: 204 });
  });

/** Adds `{ userNames }` to the group. */
export const POST = change(true);
/** Removes `{ userNames }` from the group. */
export const DELETE = change(false);
