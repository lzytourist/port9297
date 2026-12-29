import { route, targetOf } from "@/server/http";
import { listIdentityPools, listUserPools } from "@/server/services/cognito";

export const GET = route(async (request) => {
  const t = targetOf(request);
  const [userPools, identityPools] = await Promise.all([
    listUserPools(t).catch(() => []),
    listIdentityPools(t).catch(() => []),
  ]);
  return Response.json({ userPools, identityPools });
});
