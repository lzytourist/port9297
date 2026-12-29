import { describe, expect, it } from "vitest";
import {
  buildShapeSkeleton,
  CURATED_CONSOLES,
  curatedConsoleForService,
  GUIDED_LABS,
  stripAwsDocHtml,
  validateSnapshotBundle,
  type BotocoreShape,
} from "@/lib/platform";

describe("Botocore HTML stripping & input skeleton builder", () => {
  it("strips AWS HTML tags and decodes entities cleanly", () => {
    const raw = "<p>Creates a <code>Bucket</code> &amp; sets &quot;ACL&quot; &lt;default&gt;.</p><p>Second line.</p>";
    expect(stripAwsDocHtml(raw)).toBe('Creates a Bucket & sets "ACL" <default>.\nSecond line.');
    expect(stripAwsDocHtml(undefined)).toBe("");
  });

  it("generates nested JSON skeletons, honors requiredOnly, and guards against cycles", () => {
    const shapes: Record<string, BotocoreShape> = {
      CreateInput: {
        type: "structure",
        required: ["Bucket"],
        members: {
          Bucket: { shape: "Str" },
          Count: { shape: "Int" },
          Tags: { shape: "TagMap" },
          Items: { shape: "StrList" },
          Next: { shape: "CreateInput" }, // recursive cycle!
        },
      },
      Str: { type: "string" },
      Int: { type: "integer" },
      TagMap: { type: "map", key: { shape: "Str" }, value: { shape: "Str" } },
      StrList: { type: "list", member: { shape: "Str" } },
    };

    const full = buildShapeSkeleton(shapes, "CreateInput") as Record<string, unknown>;
    expect(full.Bucket).toBe("");
    expect(full.Count).toBe(0);
    expect(full.Tags).toEqual({ key: "" });
    expect(full.Items).toEqual([""]);
    expect(full.Next).toEqual({});

    const reqOnly = buildShapeSkeleton(shapes, "CreateInput", { requiredOnly: true }) as Record<string, unknown>;
    expect(reqOnly).toEqual({ Bucket: "" });
  });
});

describe("Curated Support Matrix, Snapshot validator & Guided Labs", () => {
  it("maps 35+ curated consoles and resolves aliases", () => {
    expect(CURATED_CONSOLES.length).toBeGreaterThanOrEqual(35);
    expect(curatedConsoleForService("s3")?.href).toBe("/s3");
    expect(curatedConsoleForService("s3api")?.href).toBe("/s3");
    expect(curatedConsoleForService("states")?.href).toBe("/stepfunctions/state-machines");
    expect(curatedConsoleForService("configservice")?.href).toBe("/config");
    expect(curatedConsoleForService("sesv2")?.href).toBe("/ses");
    expect(curatedConsoleForService("unknown-svc")).toBeUndefined();
  });

  it("validates snapshot bundles", () => {
    expect(
      validateSnapshotBundle({
        format: "port9297-snapshot",
        version: 1,
        name: "demo",
        createdAt: "2026-12-29T00:00:00Z",
        sourceRegion: "us-east-1",
        counts: {},
        data: {},
      }),
    ).toBeNull();
    expect(validateSnapshotBundle({})).toMatch(/port9297-snapshot/);
    expect(validateSnapshotBundle({ format: "port9297-snapshot", version: 99, name: "x", data: {} })).toMatch(
      /version/,
    );
  });

  it("defines 5 guided labs with unique IDs and console links", () => {
    expect(GUIDED_LABS.length).toBe(5);
    const ids = new Set(GUIDED_LABS.map((l) => l.id));
    expect(ids.size).toBe(5);
    for (const lab of GUIDED_LABS) {
      expect(lab.steps.length).toBeGreaterThanOrEqual(2);
      for (const step of lab.steps) {
        expect(step.consoleHref.startsWith("/")).toBe(true);
      }
    }
  });
});
