import { describe, expect, it } from "vitest";
import { parsePort } from "@/server/emulator/config";
import { parseCredentials } from "@/server/emulator/files";
import { parseStartupLine } from "@/server/emulator/manager";

describe("parsePort", () => {
  it("accepts whole numbers in range", () => {
    expect(parsePort("9297")).toBe(9297);
    expect(parsePort(1)).toBe(1);
    expect(parsePort("65535")).toBe(65535);
  });

  it("rejects anything else", () => {
    for (const value of ["0", "65536", "-1", "12.5", "9297abc", " 9297", "", null, undefined, {}, 1.5]) {
      expect(parsePort(value)).toBeNull();
    }
  });
});

describe("parseCredentials", () => {
  it("reads the default profile", () => {
    const ini = "[default]\naws_access_key_id = EMULATORABCDEF012345\naws_secret_access_key = SECRET\n";
    expect(parseCredentials(ini)).toEqual({
      accessKeyId: "EMULATORABCDEF012345",
      secretAccessKey: "SECRET",
    });
  });

  it("ignores other profiles and comments", () => {
    const ini = [
      "# comment",
      "[other]",
      "aws_access_key_id = WRONG",
      "aws_secret_access_key = WRONG",
      "[default]",
      "aws_access_key_id=RIGHT",
      "aws_secret_access_key=ALSO_RIGHT",
    ].join("\r\n");
    expect(parseCredentials(ini)).toEqual({ accessKeyId: "RIGHT", secretAccessKey: "ALSO_RIGHT" });
  });

  it("returns null when a key is missing", () => {
    expect(parseCredentials("[default]\naws_access_key_id = X\n")).toBeNull();
    expect(parseCredentials("")).toBeNull();
  });
});

describe("parseStartupLine", () => {
  it("finds the port in the server information line", () => {
    const line = JSON.stringify({
      level: "INFO",
      fields: {
        message: "emulator server information",
        endpoint_url: "https://127.0.0.1:41234",
        health_check_url: "https://127.0.0.1:41234/__admin/health",
      },
    });
    expect(parseStartupLine(line)).toEqual({ port: 41234 });
  });

  it("ignores other info lines", () => {
    const line = JSON.stringify({ level: "INFO", fields: { message: "aws-emulator emulator starting" } });
    expect(parseStartupLine(line)).toBeNull();
    expect(parseStartupLine("This emulator collects usage and error telemetry: disabled")).toBeNull();
  });

  it("reports failures", () => {
    expect(
      parseStartupLine("emulator serve failed: server I/O error: Address already in use"),
    ).toEqual({ error: "emulator serve failed: server I/O error: Address already in use" });
    const json = JSON.stringify({ level: "ERROR", fields: { message: "bind failed" } });
    expect(parseStartupLine(json)).toEqual({ error: "bind failed" });
  });
});
