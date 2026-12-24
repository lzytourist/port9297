import { HttpError, readJson, route, targetOf } from "@/server/http";
import { iamNameParam, setPolicyAttachment } from "@/server/services/iam";
import { arnOf } from "../shared";

const change = (attach: boolean) =>
  route(async (request) => {
    const { entities } = await readJson<{ entities?: unknown }>(request);
    if (!Array.isArray(entities) || entities.length === 0 || entities.length > 100) {
      throw new HttpError(400, "InvalidEntities", "Choose the users, groups or roles.");
    }
    const arn = arnOf(request);
    for (const e of entities as { kind?: unknown; name?: unknown }[]) {
      const kind = e?.kind === "user" || e?.kind === "group" || e?.kind === "role" ? e.kind : null;
      if (!kind) throw new HttpError(400, "InvalidEntities", "Unknown entity type.");
      await setPolicyAttachment(targetOf(request), kind, iamNameParam(e.name, kind === "group" ? 128 : 64), arn, attach);
    }
    return new Response(null, { status: 204 });
  });

/** "Attach" on the Entities attached tab. Body: `{ entities: [{ kind, name }] }`. */
export const POST = change(true);
/** "Detach". Body: `{ entities: [{ kind, name }] }`. */
export const DELETE = change(false);
