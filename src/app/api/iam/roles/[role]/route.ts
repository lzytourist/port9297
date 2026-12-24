import { HttpError, readJson, route, targetOf } from "@/server/http";
import { deleteRole, descriptionParam, getRole, iamNameParam, updateRole } from "@/server/services/iam";

type Context = RouteContext<"/api/iam/roles/[role]">;

export const GET = route(async (request, { params }: Context) =>
  Response.json(await getRole(targetOf(request), iamNameParam((await params).role))),
);

/** Edits the role's summary. Body: `{ description?, maxSessionDuration? }` (seconds, 1 to 12 hours). */
export const PATCH = route(async (request, { params }: Context) => {
  const body = await readJson<{ description?: unknown; maxSessionDuration?: unknown }>(request);
  const max = body.maxSessionDuration;
  if (max !== undefined && (!Number.isInteger(max) || (max as number) < 3600 || (max as number) > 43200)) {
    throw new HttpError(400, "InvalidMaxSessionDuration", "Choose 1 to 12 hours.");
  }
  await updateRole(targetOf(request), iamNameParam((await params).role), {
    description: body.description === undefined ? undefined : (descriptionParam(body.description) ?? ""),
    maxSessionDuration: max as number | undefined,
  });
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request, { params }: Context) => {
  await deleteRole(targetOf(request), iamNameParam((await params).role));
  return new Response(null, { status: 204 });
});
