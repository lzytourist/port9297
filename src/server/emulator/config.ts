import os from "node:os";
import path from "node:path";

/** AWS Emulator always serves on this host; `localhost` breaks S3 host-style requests. */
export const EMULATOR_HOST = "127.0.0.1";

/** Folder where the emulator writes one sub-folder per port (credentials, CA, config). */
export function emulatorHome(): string {
  return process.env.EMULATOR_HOME ?? path.join(os.homedir(), ".aws", "emulator");
}

/** The emulator binary to start. Override with AWS_EMULATOR_BIN. */
export function emulatorBinary(): string {
  return process.env.AWS_EMULATOR_BIN ?? "aws-emulator";
}

export function instanceDir(port: number): string {
  return path.join(emulatorHome(), String(port));
}

export function endpointFor(port: number): string {
  return `https://${EMULATOR_HOST}:${port}`;
}

/** Returns a valid TCP port number, or null. Accepts numbers and numeric strings only. */
export function parsePort(value: unknown): number | null {
  const text = typeof value === "number" ? String(value) : value;
  if (typeof text !== "string" || !/^\d{1,5}$/.test(text)) return null;
  const port = Number(text);
  return port >= 1 && port <= 65535 ? port : null;
}
