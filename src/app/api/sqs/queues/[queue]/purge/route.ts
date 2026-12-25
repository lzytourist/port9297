import { route, targetOf } from "@/server/http";
import { queueNameParam } from "@/server/routes/sqs";
import { purgeQueue } from "@/server/services/sqs";

export const POST = route(async (request, { params }: RouteContext<"/api/sqs/queues/[queue]/purge">) => {
  await purgeQueue(targetOf(request), queueNameParam((await params).queue));
  return new Response(null, { status: 204 });
});
