import { readJson, route, targetOf } from "@/server/http";
import { entriesParam, obj } from "@/server/routes/events";
import { putEvents } from "@/server/services/events";

/** Body: `{ entries }`. */
export const POST = route(async (request) => Response.json(await putEvents(targetOf(request), entriesParam(obj(await readJson(request)).entries))));
