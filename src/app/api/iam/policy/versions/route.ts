import { HttpError, readJson, route, targetOf } from "@/server/http";
import { parsePolicyDocument } from "@/server/routes/iam";
import {
  createPolicyVersion,
  deletePolicyVersions,
  setDefaultPolicyVersion,
  versionIdParam,
} from "@/server/services/iam";
import { arnOf } from "../shared";

/** Saves an edit as a new version. Body: `{ document, setAsDefault }`. */
export const POST = route(async (request) => {
  const body = await readJson<{ document?: unknown; setAsDefault?: unknown }>(request);
  const result = await createPolicyVersion(
    targetOf(request),
    arnOf(request),
    parsePolicyDocument(body.document),
    body.setAsDefault !== false,
  );
  return Response.json(result, { status: 201 });
});

/** Sets the default version. Body: `{ versionId }`. */
export const PATCH = route(async (request) => {
  const { versionId } = await readJson<{ versionId?: unknown }>(request);
  await setDefaultPolicyVersion(targetOf(request), arnOf(request), versionIdParam(versionId));
  return new Response(null, { status: 204 });
});

/** Deletes non-default versions. Body: `{ versionIds }`. */
export const DELETE = route(async (request) => {
  const { versionIds } = await readJson<{ versionIds?: unknown }>(request);
  if (!Array.isArray(versionIds) || versionIds.length === 0) throw new HttpError(400, "InvalidVersions", "Choose versions to delete.");
  await deletePolicyVersions(targetOf(request), arnOf(request), versionIds.map(versionIdParam));
  return new Response(null, { status: 204 });
});
