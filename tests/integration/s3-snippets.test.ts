import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { instanceDir } from "@/server/emulator/config";
import { startEmulator, stopEmulator } from "@/server/emulator/manager";
import { clearCalls, listCalls } from "@/server/recorder/recorder";
import { BLOCK_ALL, DEFAULT_ENCRYPTION } from "@/lib/s3";
import * as s3 from "@/server/services/s3";

// Runs the S3 service against a real emulator, then replays the recorded CLI commands with
// the real AWS CLI. A snippet that the CLI rejects fails the test.
let port = 0;

beforeAll(async () => {
  ({ port } = await startEmulator(0));
});

afterAll(async () => {
  if (!port) return;
  await stopEmulator(port).catch(() => {});
  try {
    rmdirSync(instanceDir(port)); // only if empty
  } catch {
    // leave it
  }
});

function cliEnv(): NodeJS.ProcessEnv {
  const dir = instanceDir(port);
  const env = { ...process.env };
  for (const name of ["AWS_PROFILE", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"]) {
    delete env[name];
  }
  return {
    ...env,
    AWS_SHARED_CREDENTIALS_FILE: path.join(dir, "emulator_credentials"),
    AWS_CONFIG_FILE: path.join(dir, "config"),
    AWS_EC2_METADATA_DISABLED: "true",
    AWS_PAGER: "",
  };
}

describe("S3 service and CLI snippets", () => {
  it("works against the emulator and records runnable CLI commands", async () => {
    const t = { port, region: "us-east-1" };
    clearCalls(port);

    await s3.createBucket(t, {
      name: "snippet-src",
      ownership: "BucketOwnerEnforced",
      publicAccess: BLOCK_ALL,
      versioning: false,
      tags: [],
      encryption: DEFAULT_ENCRYPTION,
      objectLock: false,
    });
    await s3.putObject(t, "snippet-src", "my docs/hello world.txt", new TextEncoder().encode("hi"), "text/plain");
    await s3.createFolder(t, "snippet-src", "", "photos");
    const root = await s3.listObjects(t, "snippet-src", "");
    expect(root.folders.sort()).toEqual(["my docs/", "photos/"]);
    const head = await s3.getObjectDetails(t, "snippet-src", "my docs/hello world.txt");
    expect(head).toMatchObject({ size: 2, contentType: "text/plain" });
    await s3.getObject(t, "snippet-src", "my docs/hello world.txt");
    const deleted = await s3.deleteObjects(t, "snippet-src", [], ["my docs/"]);
    expect(deleted).toEqual({ deleted: 1, errors: [] });

    const calls = listCalls({ port });
    expect(calls.every((c) => c.ok)).toBe(true);

    // Replay against a second bucket so each command acts on fresh state.
    const work = mkdtempSync(path.join(tmpdir(), "port9297-cli-"));
    writeFileSync(path.join(work, "file-to-upload"), "hi");
    try {
      for (const call of calls) {
        const command = call.snippets.cli.replaceAll("snippet-src", "snippet-cli");
        expect(command).not.toMatch(/checksum/);
        execFileSync("bash", ["-c", command], { cwd: work, env: cliEnv(), stdio: "pipe" });
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});
