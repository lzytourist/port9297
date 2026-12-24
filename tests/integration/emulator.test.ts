import { existsSync, rmdirSync } from "node:fs";
import { GetCallerIdentityCommand } from "@aws-sdk/client-sts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getClient } from "@/server/aws/clients";
import { instanceDir } from "@/server/emulator/config";
import { discoverInstances } from "@/server/emulator/discovery";
import { startEmulator, stopEmulator } from "@/server/emulator/manager";

// Starts a real aws-emulator on a free port. Requires AWS Emulator to be installed.
let port: number;
let startedPort: number;

beforeAll(async () => {
  ({ port } = await startEmulator(0));
  startedPort = port;
});

afterAll(async () => {
  if (port) await stopEmulator(port).catch(() => {});
  // The emulator removes its files on a clean stop but leaves the empty port folder.
  // rmdir only removes it if it is empty, so nothing else is ever deleted.
  if (startedPort) {
    try {
      rmdirSync(instanceDir(startedPort));
    } catch {
      // Not empty or already gone: leave it.
    }
  }
});

describe("emulator connection layer", () => {
  it("discovers the emulator it started as running and managed", async () => {
    const instance = (await discoverInstances()).find((i) => i.port === port);
    expect(instance).toMatchObject({ status: "running", managed: true });
  });

  it("signs requests with the emulator's per-run keys and trusts its CA", async () => {
    const sts = await getClient("sts", port, "us-east-1");
    const identity = await sts.send(new GetCallerIdentityCommand({}));
    expect(identity.Account).toBe("000000000000");
  });

  it("stops the emulator and its files go away", async () => {
    await stopEmulator(port);
    expect(existsSync(`${instanceDir(port)}/emulator_credentials`)).toBe(false);
    expect((await discoverInstances()).some((i) => i.port === port)).toBe(false);
    port = 0;
  });
});
