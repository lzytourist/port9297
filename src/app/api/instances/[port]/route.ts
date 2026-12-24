import { parsePort } from "@/server/emulator/config";
import { NotManagedError, stopEmulator } from "@/server/emulator/manager";
import { HttpError, route } from "@/server/http";

/** Stops an emulator that this console started. */
export const DELETE = route(async (_request, { params }: RouteContext<"/api/instances/[port]">) => {
  const port = parsePort((await params).port);
  if (!port) throw new HttpError(400, "InvalidPort", "Invalid port.");
  try {
    await stopEmulator(port);
  } catch (error) {
    if (error instanceof NotManagedError) throw new HttpError(409, "NotManaged", error.message);
    throw error;
  }
  return new Response(null, { status: 204 });
});
