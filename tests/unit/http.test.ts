import { describe, expect, it } from "vitest";
import { assertSameOrigin, HttpError, targetOf, toErrorResponse } from "@/server/http";

const req = (headers: Record<string, string>) =>
  new Request("http://127.0.0.1:3000/api/x", { method: "POST", headers });

describe("assertSameOrigin", () => {
  it("allows same-origin and direct requests", () => {
    expect(() => assertSameOrigin(req({ "sec-fetch-site": "same-origin" }))).not.toThrow();
    expect(() => assertSameOrigin(req({}))).not.toThrow();
    expect(() =>
      assertSameOrigin(req({ origin: "http://127.0.0.1:3000", host: "127.0.0.1:3000" })),
    ).not.toThrow();
  });

  it("blocks other sites, including other local ports", () => {
    expect(() => assertSameOrigin(req({ "sec-fetch-site": "cross-site" }))).toThrow(HttpError);
    expect(() => assertSameOrigin(req({ "sec-fetch-site": "same-site" }))).toThrow(HttpError);
    expect(() =>
      assertSameOrigin(req({ origin: "http://127.0.0.1:8080", host: "127.0.0.1:3000" })),
    ).toThrow(HttpError);
  });
});

describe("targetOf", () => {
  it("reads port and region, defaulting the region", () => {
    expect(targetOf(req({ "x-emulator-port": "9297" }))).toEqual({ port: 9297, region: "us-east-1" });
    expect(
      targetOf(req({ "x-emulator-port": "9297", "x-emulator-region": "ap-southeast-1" })),
    ).toEqual({ port: 9297, region: "ap-southeast-1" });
  });

  it("rejects a missing port or a bad region", () => {
    expect(() => targetOf(req({}))).toThrow(HttpError);
    expect(() => targetOf(req({ "x-emulator-port": "9297", "x-emulator-region": "../etc" }))).toThrow(
      HttpError,
    );
  });
});

describe("toErrorResponse", () => {
  it("marks NotImplemented errors", async () => {
    const error = Object.assign(new Error("not implemented"), {
      name: "NotImplemented",
      $metadata: { httpStatusCode: 501 },
    });
    const response = toErrorResponse(error);
    expect(response.status).toBe(501);
    expect((await response.json()).error).toMatchObject({ code: "NotImplemented", notImplemented: true });
  });

  it("keeps AWS error codes and messages", async () => {
    const error = Object.assign(new Error("The specified bucket does not exist"), {
      name: "NoSuchBucket",
      $metadata: { httpStatusCode: 404 },
    });
    const response = toErrorResponse(error);
    expect(response.status).toBe(404);
    expect((await response.json()).error).toEqual({
      code: "NoSuchBucket",
      message: "The specified bucket does not exist",
      notImplemented: false,
    });
  });
});
