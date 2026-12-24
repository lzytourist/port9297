import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { instanceDir } from "./config";

export interface EmulatorCredentials {
  accessKeyId: string;
  secretAccessKey: string;
}

export interface InstanceFiles {
  credentials: EmulatorCredentials;
  ca: string;
  /** Changes every time the emulator restarts on this port. Used as a cache key. */
  credentialsMtimeMs: number;
}

/**
 * Reads the `[default]` profile of the emulator's `emulator_credentials` INI file.
 * Returns null if either key is missing.
 */
export function parseCredentials(ini: string): EmulatorCredentials | null {
  let section = "";
  const values: Record<string, string> = {};
  for (const rawLine of ini.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    const header = /^\[(.+)\]$/.exec(line);
    if (header) {
      section = header[1].trim();
      continue;
    }
    if (section !== "default") continue;
    const eq = line.indexOf("=");
    if (eq > 0) values[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  const accessKeyId = values.aws_access_key_id;
  const secretAccessKey = values.aws_secret_access_key;
  return accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : null;
}

/**
 * Reads the per-run credentials and CA certificate for the emulator on `port`.
 * Returns null when the files are missing (emulator not running, or started with `--auth off`).
 */
export async function readInstanceFiles(port: number): Promise<InstanceFiles | null> {
  const dir = instanceDir(port);
  const credentialsPath = path.join(dir, "emulator_credentials");
  try {
    const [ini, ca, info] = await Promise.all([
      readFile(credentialsPath, "utf8"),
      readFile(path.join(dir, "ca.pem"), "utf8"),
      stat(credentialsPath),
    ]);
    const credentials = parseCredentials(ini);
    if (!credentials) return null;
    return { credentials, ca, credentialsMtimeMs: info.mtimeMs };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
