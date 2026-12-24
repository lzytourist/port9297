import { describe, expect, it } from "vitest";
import { deleteObjectsPhrase, folderHref, metadataError, objectHref, objectUrl, pathCrumbs, s3TagsError } from "@/lib/s3";
import { PRESIGN_OPERATION, snippetsFor } from "@/lib/snippets";

describe("S3 links", () => {
  it("builds breadcrumbs for each folder of a key", () => {
    expect(pathCrumbs("b1x", "a/b/file.txt").map((c) => c.text)).toEqual(["S3", "General purpose buckets", "b1x", "a", "b"]);
    expect(pathCrumbs("b1x", "a/b/").at(-1)).toEqual({ text: "b", href: folderHref("b1x", "a/b/") });
  });

  it("encodes keys in links and object URLs", () => {
    expect(objectHref("bkt", "dir/a b.txt", "v1")).toBe("/s3/buckets/bkt/object?key=dir%2Fa%20b.txt&versionId=v1");
    expect(objectUrl(9000, "bkt", "dir/a b.txt")).toBe("https://127.0.0.1:9000/bkt/dir/a%20b.txt");
  });
});

describe("S3 validation", () => {
  it("checks tag limits and duplicates", () => {
    expect(s3TagsError([{ key: "a", value: "1" }], 10)).toBeNull();
    expect(s3TagsError(Array.from({ length: 11 }, (_, i) => ({ key: `k${i}`, value: "" })), 10)).toMatch(/up to 10/);
    expect(s3TagsError([{ key: "a", value: "" }, { key: "a", value: "" }], 10)).toMatch(/only once/);
    expect(s3TagsError([{ key: "aws:x", value: "" }], 10)).toMatch(/aws:/);
  });

  it("checks metadata keys", () => {
    expect(metadataError([{ type: "System defined", key: "Content-Type", value: "text/plain" }])).toBeNull();
    expect(metadataError([{ type: "System defined", key: "X-Foo", value: "1" }])).toMatch(/system-defined/);
    expect(metadataError([{ type: "User defined", key: "bad key", value: "1" }])).toMatch(/can't be used/);
  });

  it("asks for the console's delete phrase", () => {
    expect(deleteObjectsPhrase("Unversioned", false)).toBe("permanently delete");
    expect(deleteObjectsPhrase("Enabled", false)).toBe("delete");
    expect(deleteObjectsPhrase("Suspended", true)).toBe("permanently delete");
  });
});

describe("presigned URL snippets", () => {
  it("shows the local signing commands instead of get-object", () => {
    const s = snippetsFor("s3", PRESIGN_OPERATION, { Bucket: "bkt", Key: "a.txt", ExpiresIn: 900 });
    expect(s.cli).toBe("aws s3 presign s3://bkt/a.txt --expires-in 900");
    expect(s.javascript).toContain("getSignedUrl(client, command, { expiresIn: 900 })");
    expect(s.python).toContain('generate_presigned_url(\n    "get_object"');
  });
});
