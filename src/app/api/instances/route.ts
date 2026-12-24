import { parsePort } from "@/server/emulator/config";
import { discoverInstances } from "@/server/emulator/discovery";
import { EmulatorStartError, startEmulator } from "@/server/emulator/manager";
import { HttpError, readJson, route } from "@/server/http";

/** Lists emulators found under ~/.aws/emulator with their health. */
export const GET = route(async () => {
  return Response.json({ instances: await discoverInstances() });
});

/** Starts a new emulator. Body: `{ "port": 9297 }`, or `{}` / `{ "port": 0 }` for any free port. */
export const POST = route(async (request) => {
  const body = await readJson<{ port?: unknown }>(request);
  const port = body.port === undefined || body.port === 0 ? 0 : parsePort(body.port);
  if (port === null) {
    throw new HttpError(400, "InvalidPort", "Port must be a whole number from 1 to 65535.");
  }
  try {
    const started = await startEmulator(port);
    return Response.json(started, { status: 201 });
  } catch (error) {
    if (error instanceof EmulatorStartError) {
      throw new HttpError(500, "EmulatorStartFailed", error.message);
    }
    throw error;
  }
});
