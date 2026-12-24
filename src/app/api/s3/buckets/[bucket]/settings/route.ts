import type { CORSRule } from "@aws-sdk/client-s3";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { encryptionParam, jsonTextParam, ownershipParam, publicAccessParam } from "@/server/routes/s3";
import { bucketParam } from "@/server/services/params";
import {
  getBucketPermissions,
  getBucketProperties,
  setBucketPolicy,
  setBucketTags,
  setCors,
  setEncryption,
  setObjectLockRetention,
  setOwnership,
  setPublicAccessBlock,
  setVersioning,
  setWebsite,
  tagsParam,
} from "@/server/services/s3";

type Context = RouteContext<"/api/s3/buckets/[bucket]/settings">;

/** `?tab=properties` or `?tab=permissions`: the settings shown on that tab. */
export const GET = route(async (request, { params }: Context) => {
  const bucket = bucketParam((await params).bucket);
  const tab = new URL(request.url).searchParams.get("tab");
  if (tab === "permissions") return Response.json(await getBucketPermissions(targetOf(request), bucket));
  return Response.json(await getBucketProperties(targetOf(request), bucket));
});

/** Saves one setting, as each "Edit" page does. Body: `{ setting, value }`. */
export const PUT = route(async (request, { params }: Context) => {
  const bucket = bucketParam((await params).bucket);
  const t = targetOf(request);
  const { setting, value } = await readJson<{ setting?: unknown; value?: unknown }>(request);
  const v = (value ?? {}) as Record<string, unknown>;
  switch (setting) {
    case "versioning":
      if (value !== "Enabled" && value !== "Suspended") throw new HttpError(400, "InvalidVersioning", "Choose Enable or Suspend.");
      await setVersioning(t, bucket, value);
      break;
    case "tags":
      await setBucketTags(t, bucket, tagsParam(value, 50));
      break;
    case "encryption":
      await setEncryption(t, bucket, encryptionParam(value));
      break;
    case "objectLock": {
      if (value === null) {
        await setObjectLockRetention(t, bucket, null);
        break;
      }
      const mode = v.mode;
      if (mode !== "GOVERNANCE" && mode !== "COMPLIANCE") throw new HttpError(400, "InvalidRetention", "Choose a retention mode.");
      const n = v.period;
      if (!Number.isInteger(n) || (n as number) < 1) throw new HttpError(400, "InvalidRetention", "Enter a retention period of 1 or more.");
      await setObjectLockRetention(t, bucket, v.unit === "Years" ? { mode, years: n as number } : { mode, days: n as number });
      break;
    }
    case "website": {
      if (value === null) {
        await setWebsite(t, bucket, null);
        break;
      }
      if (v.redirectHost) {
        await setWebsite(t, bucket, {
          redirectAll: { host: String(v.redirectHost), protocol: v.protocol === "https" ? "https" : v.protocol === "http" ? "http" : undefined },
        });
        break;
      }
      if (typeof v.index !== "string" || !v.index) throw new HttpError(400, "MissingIndex", "Enter an index document.");
      let routingRules: unknown[] | undefined;
      if (typeof v.routingRules === "string" && v.routingRules.trim()) {
        const parsed = JSON.parse(jsonTextParam(v.routingRules, "redirection rules"));
        if (!Array.isArray(parsed)) throw new HttpError(400, "InvalidRoutingRules", "Redirection rules must be a JSON array.");
        routingRules = parsed;
      }
      await setWebsite(t, bucket, { index: v.index, error: typeof v.error === "string" && v.error ? v.error : undefined, routingRules });
      break;
    }
    case "publicAccess":
      await setPublicAccessBlock(t, bucket, publicAccessParam(value));
      break;
    case "policy":
      await setBucketPolicy(t, bucket, value === null ? null : jsonTextParam(value, "bucket policy"));
      break;
    case "ownership":
      await setOwnership(t, bucket, ownershipParam(value));
      break;
    case "cors": {
      if (value === null) {
        await setCors(t, bucket, null);
        break;
      }
      const rules = JSON.parse(jsonTextParam(value, "CORS configuration"));
      if (!Array.isArray(rules)) throw new HttpError(400, "InvalidCORS", "The CORS configuration must be a JSON array of rules.");
      await setCors(t, bucket, rules as CORSRule[]);
      break;
    }
    default:
      throw new HttpError(400, "UnknownSetting", "Unknown setting.");
  }
  return new Response(null, { status: 204 });
});
