import { HttpError, readJson, route, targetOf } from "@/server/http";
import { idsParam, instanceIdParam, instanceTypeParam, obj, userDataParam } from "@/server/routes/ec2";
import { getInstance, modifyInstance, setIamProfile, setMetadataOptions, setMonitoring } from "@/server/services/ec2";

export const GET = route(async (request) => Response.json(await getInstance(targetOf(request), instanceIdParam(request))));

const bad = (message: string) => new HttpError(400, "ValidationException", message);

/**
 * One change from the Actions menu. Body: `{ instanceType }`, `{ terminationProtection }`,
 * `{ stopProtection }`, `{ shutdownBehavior }`, `{ userData }`, `{ securityGroupIds }`,
 * `{ iamProfile }`, `{ monitoring }` or `{ metadata }`.
 */
export const PATCH = route(async (request) => {
  const v = obj(await readJson(request));
  const t = targetOf(request);
  const id = instanceIdParam(request);
  if ("instanceType" in v) await modifyInstance(t, id, { instanceType: instanceTypeParam(v.instanceType) });
  else if (typeof v.terminationProtection === "boolean") await modifyInstance(t, id, { terminationProtection: v.terminationProtection });
  else if (typeof v.stopProtection === "boolean") await modifyInstance(t, id, { stopProtection: v.stopProtection });
  else if (v.shutdownBehavior === "stop" || v.shutdownBehavior === "terminate") await modifyInstance(t, id, { shutdownBehavior: v.shutdownBehavior });
  else if ("userData" in v) await modifyInstance(t, id, { userData: userDataParam(v.userData) });
  else if ("securityGroupIds" in v) await modifyInstance(t, id, { securityGroupIds: idsParam(v.securityGroupIds, "sg") });
  else if ("iamProfile" in v) {
    const name = typeof v.iamProfile === "string" ? v.iamProfile : "";
    if (name && !/^[\w+=,.@-]{1,128}$/.test(name)) throw bad("Choose an IAM role.");
    await setIamProfile(t, id, name);
  } else if (typeof v.monitoring === "boolean") await setMonitoring(t, [id], v.monitoring);
  else if ("metadata" in v) {
    const m = obj(v.metadata);
    const hopLimit = typeof m.hopLimit === "number" ? m.hopLimit : NaN;
    if (!Number.isInteger(hopLimit) || hopLimit < 1 || hopLimit > 64) throw bad("The metadata response hop limit must be between 1 and 64.");
    await setMetadataOptions(t, id, { accessible: m.accessible !== false, version: m.version === "optional" ? "optional" : "required", hopLimit, tags: m.tags === true });
  } else throw bad("Nothing to change.");
  return new Response(null, { status: 204 });
});
