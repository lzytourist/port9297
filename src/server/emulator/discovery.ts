import { readdir } from "node:fs/promises";
import { emulatorHome, endpointFor, parsePort } from "./config";
import { readInstanceFiles } from "./files";
import { checkHealth } from "./health";
import { managedPorts } from "./manager";

export interface EmulatorInstance {
  port: number;
  endpoint: string;
  /** running: answers its health check. stale: files left behind, nothing answering. */
  status: "running" | "stale";
  /** True when this console started it (and so may stop it). */
  managed: boolean;
  startedAt?: string;
}

/**
 * Finds emulators by their per-port folders under the emulator home and checks each one.
 * Emulators started with `--auth off` write no credentials and are not listed.
 */
export async function discoverInstances(): Promise<EmulatorInstance[]> {
  let entries: string[];
  try {
    entries = await readdir(emulatorHome());
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }

  const managed = managedPorts();
  const ports = entries.map(parsePort).filter((p): p is number => p !== null);
  const found = await Promise.all(
    ports.map(async (port): Promise<EmulatorInstance | null> => {
      const files = await readInstanceFiles(port);
      if (!files) return null;
      const healthy = await checkHealth(port, files.ca);
      return {
        port,
        endpoint: endpointFor(port),
        status: healthy ? "running" : "stale",
        managed: managed.has(port),
        startedAt: managed.get(port)?.startedAt,
      };
    }),
  );
  return found.filter((i): i is EmulatorInstance => i !== null).sort((a, b) => a.port - b.port);
}
