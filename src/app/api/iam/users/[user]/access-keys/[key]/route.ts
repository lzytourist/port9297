import { readJson, route, targetOf } from "@/server/http";
import { accessKeyIdParam, deleteAccessKey, iamNameParam, setAccessKeyStatus } from "@/server/services/iam";

type Context = RouteContext<"/api/iam/users/[user]/access-keys/[key]">;

/** Activates or deactivates a key. Body: `{ status: "Active" | "Inactive" }`. */
export const PATCH = route(async (request, { params }: Context) => {
  const { user, key } = await params;
  const { status } = await readJson<{ status?: unknown }>(request);
  await setAccessKeyStatus(targetOf(request), iamNameParam(user), accessKeyIdParam(key), status === "Inactive" ? "Inactive" : "Active");
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request, { params }: Context) => {
  const { user, key } = await params;
  await deleteAccessKey(targetOf(request), iamNameParam(user), accessKeyIdParam(key));
  return new Response(null, { status: 204 });
});
