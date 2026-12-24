import "server-only";
import { HttpError } from "@/server/http";

/** Checks a bucket name taken from a URL. Loose on purpose: the emulator applies the real rules. */
export function bucketParam(value: string): string {
  if (!/^[A-Za-z0-9._-]{1,255}$/.test(value)) {
    throw new HttpError(400, "InvalidBucketName", `"${value}" is not a valid bucket name.`);
  }
  return value;
}

/** Reads a required, non-empty string from query parameters. */
export function requiredQuery(url: URL, name: string): string {
  const value = url.searchParams.get(name);
  if (!value) throw new HttpError(400, "MissingParameter", `The "${name}" parameter is required.`);
  return value;
}

export function stringArray(value: unknown, name: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) {
    throw new HttpError(400, "InvalidParameter", `"${name}" must be a list of strings.`);
  }
  return value as string[];
}
