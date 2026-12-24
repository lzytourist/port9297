import { HttpError, route, targetOf } from "@/server/http";
import { listEventBuses, listQueues, listTableStreams, listTopics } from "@/server/services/lambda-extras";

/** Resources the Add trigger and Add destination pages pick from: `?type=queues|streams|topics|buses`. */
export const GET = route(async (request) => {
  const t = targetOf(request);
  switch (new URL(request.url).searchParams.get("type")) {
    case "queues":
      return Response.json({ resources: await listQueues(t) });
    case "streams":
      return Response.json({ resources: await listTableStreams(t) });
    case "topics":
      return Response.json({ resources: await listTopics(t) });
    case "buses":
      return Response.json({ resources: await listEventBuses(t) });
    default:
      throw new HttpError(400, "InvalidType", "Choose queues, streams, topics or buses.");
  }
});
