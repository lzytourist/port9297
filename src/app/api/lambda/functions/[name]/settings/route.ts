import { HttpError, readJson, route, targetOf } from "@/server/http";
import {
  asyncParam,
  destinationParam,
  environmentParam,
  generalParam,
  loggingParam,
  runtimeSettingsParam,
  tagsParam,
  urlParam,
} from "@/server/routes/lambda";
import {
  deleteFunctionUrl,
  functionParam,
  getAsyncConfigOrDefault,
  getSettings,
  setAsyncConfig,
  setEnvironment,
  setFunctionUrl,
  setGeneral,
  setLayers,
  setLogging,
  setProvisioned,
  setRecursiveLoop,
  setReservedConcurrency,
  setRuntimeSettings,
  setTags,
} from "@/server/services/lambda";

type Context = RouteContext<"/api/lambda/functions/[name]/settings">;

/** Tags, function URL, concurrency, permissions, triggers and asynchronous invocation settings. */
export const GET = route(async (request, { params }: Context) => {
  const name = functionParam((await params).name);
  return Response.json(await getSettings(targetOf(request), name));
});

/** Saves one setting, as each Edit page does. Body: `{ setting, value }`. */
export const PUT = route(async (request, { params }: Context) => {
  const name = functionParam((await params).name);
  const t = targetOf(request);
  const { setting, value } = await readJson<{ setting?: unknown; value?: unknown }>(request);
  const v = (value ?? {}) as Record<string, unknown>;
  switch (setting) {
    case "general":
      await setGeneral(t, name, generalParam(value));
      break;
    case "runtime":
      await setRuntimeSettings(t, name, runtimeSettingsParam(value));
      break;
    case "environment":
      await setEnvironment(t, name, environmentParam(value));
      break;
    case "tags":
      await setTags(t, name, tagsParam(value));
      break;
    case "layers": {
      const arns = Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : null;
      if (!arns || arns.length > 5) throw new HttpError(400, "InvalidLayers", "A function can use up to 5 layers.");
      await setLayers(t, name, arns);
      break;
    }
    case "logging":
      await setLogging(t, name, loggingParam(value));
      break;
    case "url":
      if (value === null) await deleteFunctionUrl(t, name);
      else await setFunctionUrl(t, name, urlParam(value), v.exists === true);
      break;
    case "reservedConcurrency": {
      if (value !== null && (!Number.isInteger(value) || (value as number) < 0)) {
        throw new HttpError(400, "InvalidConcurrency", "Reserved concurrency must be a whole number of 0 or more.");
      }
      await setReservedConcurrency(t, name, value as number | null);
      break;
    }
    case "provisioned": {
      const qualifier = typeof v.qualifier === "string" ? v.qualifier : "";
      if (!qualifier || qualifier === "$LATEST") throw new HttpError(400, "InvalidQualifier", "Choose an alias or a published version.");
      const n = v.value;
      if (n !== null && (!Number.isInteger(n) || (n as number) < 1)) {
        throw new HttpError(400, "InvalidConcurrency", "Provisioned concurrency must be a whole number of 1 or more.");
      }
      await setProvisioned(t, name, qualifier, n as number | null);
      break;
    }
    case "recursion":
      if (value !== "Allow" && value !== "Terminate") throw new HttpError(400, "InvalidRecursion", "Choose Allow or Terminate.");
      await setRecursiveLoop(t, name, value);
      break;
    case "async": {
      const current = await getAsyncConfigOrDefault(t, name);
      await setAsyncConfig(t, name, { ...current, ...asyncParam(value) });
      break;
    }
    case "addDestination": {
      const d = destinationParam(value);
      const current = await getAsyncConfigOrDefault(t, name);
      if (current.destinations.some((x) => x.condition === d.condition)) {
        throw new HttpError(409, "DestinationExists", `This function already has an ${d.condition === "OnSuccess" ? "On success" : "On failure"} destination. Remove it first.`);
      }
      await setAsyncConfig(t, name, { ...current, destinations: [...current.destinations, d] });
      break;
    }
    case "removeDestination": {
      const current = await getAsyncConfigOrDefault(t, name);
      await setAsyncConfig(t, name, { ...current, destinations: current.destinations.filter((d) => d.condition !== value) });
      break;
    }
    default:
      throw new HttpError(400, "InvalidSetting", "Unknown setting.");
  }
  return new Response(null, { status: 204 });
});
