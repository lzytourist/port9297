import { HttpError, readJson, route, targetOf } from "@/server/http";
import { triggerParam } from "@/server/routes/lambda";
import { addTrigger, deleteTrigger, functionParam } from "@/server/services/lambda";

type Context = RouteContext<"/api/lambda/functions/[name]/triggers">;

const idParam = (request: Request) => {
  const id = new URL(request.url).searchParams.get("id");
  if (!id) throw new HttpError(400, "InvalidTrigger", "Choose a trigger.");
  return id;
};

export const POST = route(async (request, { params }: Context) => {
  const name = functionParam((await params).name);
  await addTrigger(targetOf(request), name, triggerParam(await readJson(request)));
  return new Response(null, { status: 201 });
});

export const DELETE = route(async (request, { params }: Context) => {
  const name = functionParam((await params).name);
  await deleteTrigger(targetOf(request), name, idParam(request));
  return new Response(null, { status: 204 });
});
