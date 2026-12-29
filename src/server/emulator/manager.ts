import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { emulatorBinary, parsePort } from "./config";
import { readInstanceFiles } from "./files";
import { checkHealth } from "./health";

interface ManagedProcess {
  child: ChildProcess;
  port: number;
  startedAt: string;
}

// Kept on globalThis so the list survives Next.js hot reloads in development.
const state = ((globalThis as { __port9297Emulators?: Map<number, ManagedProcess> })
  .__port9297Emulators ??= new Map<number, ManagedProcess>());

let exitHookInstalled = false;
function installExitHook() {
  if (exitHookInstalled) return;
  exitHookInstalled = true;
  // Don't leave emulators running after the console stops.
  process.once("exit", () => {
    for (const { child } of state.values()) child.kill("SIGTERM");
  });
}

export class EmulatorStartError extends Error {}
export class NotManagedError extends Error {}

/**
 * Reads one line of the emulator's startup log. Returns the port once the
 * "emulator server information" line appears, or an error message for a failure line.
 */
export function parseStartupLine(line: string): { port: number } | { error: string } | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) {
    // e.g. "emulator serve failed: server I/O error: Address already in use".
    // Not just any line with "error": the telemetry notice mentions "error telemetry".
    return /\bfailed\b|^error\b/i.test(trimmed) ? { error: trimmed } : null;
  }
  try {
    const entry = JSON.parse(trimmed) as {
      level?: string;
      fields?: { message?: string; endpoint_url?: string };
    };
    if (entry.fields?.message === "emulator server information" && entry.fields.endpoint_url) {
      const port = parsePort(new URL(entry.fields.endpoint_url).port);
      return port ? { port } : null;
    }
    if (entry.level === "ERROR") return { error: entry.fields?.message ?? trimmed };
  } catch {
    // Not JSON after all; ignore.
  }
  return null;
}

export function managedPorts(): Map<number, { startedAt: string }> {
  return new Map([...state.entries()].map(([port, p]) => [port, { startedAt: p.startedAt }]));
}

/**
 * Starts `aws-emulator` with telemetry off. Pass port 0 to let the OS pick a free one.
 * Resolves once the emulator reports its endpoint and answers its health check.
 */
export async function startEmulator(port = 0, timeoutMs = 30_000): Promise<{ port: number }> {
  installExitHook();
  const child = spawn(emulatorBinary(), ["-p", String(port), "--telemetry", "off"], {
    stdio: ["ignore", "pipe", "pipe"],
  });

  const ready = await new Promise<number>((resolve, reject) => {
    const recent: string[] = [];
    const fail = (message: string) => {
      clearTimeout(timer);
      child.kill("SIGTERM");
      reject(new EmulatorStartError(message));
    };
    const timer = setTimeout(() => fail("The emulator did not start in time."), timeoutMs);

    const onLine = (line: string) => {
      recent.push(line);
      if (recent.length > 20) recent.shift();
      const result = parseStartupLine(line);
      if (!result) return;
      if ("port" in result) {
        clearTimeout(timer);
        resolve(result.port);
      } else {
        fail(result.error);
      }
    };
    for (const stream of [child.stdout, child.stderr]) {
      if (stream) createInterface({ input: stream }).on("line", onLine);
    }
    child.once("error", (error) =>
      fail(
        (error as NodeJS.ErrnoException).code === "ENOENT"
          ? `Could not find "${emulatorBinary()}". Install AWS Emulator or set AWS_EMULATOR_BIN.`
          : error.message,
      ),
    );
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new EmulatorStartError(recent.at(-1) ?? `The emulator exited with code ${code}.`));
    });
  });

  state.set(ready, { child, port: ready, startedAt: new Date().toISOString() });
  child.once("exit", () => {
    if (state.get(ready)?.child === child) state.delete(ready);
  });

  // The credentials and CA are written before the endpoint line; wait for health too.
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const files = await readInstanceFiles(ready);
    if (files && (await checkHealth(ready, files.ca))) return { port: ready };
    await new Promise((r) => setTimeout(r, 200));
  }
  return { port: ready };
}

/** Stops an emulator this app started. Never touches emulators started elsewhere. */
export async function stopEmulator(port: number, timeoutMs = 10_000): Promise<void> {
  const managed = state.get(port);
  if (!managed) {
    throw new NotManagedError(
      `The emulator on port ${port} was not started by this console, so it won't be stopped here.`,
    );
  }
  const { child } = managed;
  if (child.exitCode !== null || child.signalCode !== null) {
    state.delete(port);
    return;
  }
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill("SIGTERM");
  });
  state.delete(port);
}

/**
 * Resets a managed emulator by stopping it and starting a clean instance on the same port.
 * All in-memory state is wiped; credentials and CA are regenerated automatically.
 */
export async function resetEmulator(port: number): Promise<{ port: number }> {
  if (!state.has(port)) {
    throw new NotManagedError(
      `The emulator on port ${port} was not started by this console, so it can't be reset here.`,
    );
  }
  await stopEmulator(port);
  await new Promise((r) => setTimeout(r, 150));
  return startEmulator(port);
}
