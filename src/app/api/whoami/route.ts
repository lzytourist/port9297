import { GetCallerIdentityCommand } from "@aws-sdk/client-sts";
import { getClient } from "@/server/aws/clients";
import { route, targetOf } from "@/server/http";

/** The account and identity the selected emulator signs requests as. */
export const GET = route(async (request) => {
  const { port, region } = targetOf(request);
  const sts = await getClient("sts", port, region);
  const { Account, Arn, UserId } = await sts.send(new GetCallerIdentityCommand({}));
  return Response.json({ account: Account, arn: Arn, userId: UserId, region });
});
