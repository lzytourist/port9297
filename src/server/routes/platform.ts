import "server-only";
import {
  CURATED_CONSOLES,
  GUIDED_LABS,
  SNAPSHOT_SECTIONS,
  type SnapshotBundle,
  type SnapshotSection,
} from "@/lib/platform";
import { getCatalogOperation, getCatalogService, listCatalogServices } from "@/server/catalog/catalog";
import { invokeCatalogOperation } from "@/server/catalog/invoke";
import { managedPorts, NotManagedError } from "@/server/emulator/manager";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj } from "@/server/routes/sqs";
import { verifyLab } from "@/server/services/labs";
import {
  deleteSavedSnapshot,
  exportSnapshot,
  getSavedSnapshot,
  importSnapshot,
  listSavedSnapshots,
  resetAndRestore,
} from "@/server/services/snapshots";

const bad = (m: string) => new HttpError(400, "ValidationException", m);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const VALID_SECTIONS = new Set<string>(SNAPSHOT_SECTIONS);

// ---------- Generic API Console ----------

export const catalogGET = route(async (request) => {
  const url = new URL(request.url);
  const service = str(url.searchParams.get("service"));
  const operation = str(url.searchParams.get("operation"));

  if (service && operation) {
    return Response.json(await getCatalogOperation(service, operation));
  }
  if (service) {
    return Response.json(await getCatalogService(service));
  }
  const catalog = await listCatalogServices();
  return Response.json({
    ...catalog,
    curatedConsoles: CURATED_CONSOLES,
  });
});

export const catalogInvokePOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const service = str(b.service);
  const operation = str(b.operation);
  if (!service) throw bad("Select an AWS service.");
  if (!operation) throw bad("Select an operation.");
  let payload: Record<string, unknown> = {};
  if (typeof b.payload === "string") {
    const trimmed = b.payload.trim();
    if (trimmed) {
      try {
        const parsed = JSON.parse(trimmed);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw bad("Payload must be a JSON object.");
        }
        payload = parsed as Record<string, unknown>;
      } catch (e) {
        if (e instanceof HttpError) throw e;
        throw bad("Payload must be valid JSON.");
      }
    }
  } else if (b.payload && typeof b.payload === "object" && !Array.isArray(b.payload)) {
    payload = b.payload as Record<string, unknown>;
  }
  return Response.json(await invokeCatalogOperation(t, { service, operation, payload }));
});

// ---------- State Snapshots ----------

export const snapshotsGET = route(async (request) => {
  const t = targetOf(request);
  const url = new URL(request.url);
  const id = str(url.searchParams.get("id"));
  if (id) {
    const { bundle } = getSavedSnapshot(id);
    if (url.searchParams.get("download") === "1") {
      return new Response(JSON.stringify(bundle, null, 2), {
        headers: {
          "content-type": "application/json; charset=utf-8",
          "content-disposition": `attachment; filename="${id}.json"`,
        },
      });
    }
    return Response.json(bundle);
  }
  return Response.json({
    port: t.port,
    managed: managedPorts().has(t.port),
    snapshots: listSavedSnapshots(),
  });
});

export const snapshotsPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const kind = str(b.kind) || "export";

  const sections = Array.isArray(b.sections)
    ? b.sections.map((s) => str(s)).filter((s): s is SnapshotSection => VALID_SECTIONS.has(s))
    : undefined;

  if (kind === "export") {
    const name = str(b.name) || `snapshot-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`;
    return Response.json(
      await exportSnapshot(t, {
        name,
        description: str(b.description) || undefined,
        sections,
        saveToDisk: b.saveToDisk !== false,
      }),
      { status: 201 },
    );
  }

  if (kind === "import") {
    const snapshotId = str(b.snapshotId);
    const bundle = snapshotId ? getSavedSnapshot(snapshotId).bundle : (b.bundle as SnapshotBundle);
    return Response.json(await importSnapshot(t, bundle, sections));
  }

  if (kind === "reset") {
    try {
      return Response.json(
        await resetAndRestore(t, {
          snapshotId: str(b.snapshotId) || undefined,
          bundle: b.bundle ? (b.bundle as SnapshotBundle) : undefined,
        }),
      );
    } catch (e) {
      if (e instanceof NotManagedError) {
        throw new HttpError(400, "NotManagedError", e.message);
      }
      throw e;
    }
  }

  throw bad("Unknown snapshot action.");
});

export const snapshotsDELETE = route(async (request) => {
  const url = new URL(request.url);
  const id = str(url.searchParams.get("id"));
  if (!id) throw bad("Specify a snapshot ID.");
  deleteSavedSnapshot(id);
  return Response.json({ deleted: true });
});

// ---------- Guided Labs ----------

export const labsGET = route(async () => {
  return Response.json(GUIDED_LABS);
});

export const labsPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const labId = str(b.labId);
  if (!labId) throw bad("Specify a labId.");
  return Response.json(await verifyLab(t, labId));
});
