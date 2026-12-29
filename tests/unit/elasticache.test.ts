import { describe, expect, it } from "vitest";
import {
  cacheStatusIndicator,
  createCacheFormError,
  encodeRespCommand,
  formatRespValue,
  parameterGroupFormError,
  parseRespFrame,
  snapshotFormError,
  subnetGroupFormError,
  tokenizeRedisCommand,
} from "@/lib/elasticache";

describe("ElastiCache RESP2 wire codec & tokenizer", () => {
  it("tokenizes quoted, escaped, and plain Redis commands", () => {
    expect(tokenizeRedisCommand('SET greeting "Hello Port9297!" EX 60')).toEqual([
      "SET",
      "greeting",
      "Hello Port9297!",
      "EX",
      "60",
    ]);
    expect(tokenizeRedisCommand("SET msg 'single quoted'")).toEqual(["SET", "msg", "single quoted"]);
    expect(tokenizeRedisCommand('SET esc "a \\"quote\\" here"')).toEqual(["SET", "esc", 'a "quote" here']);
    expect(tokenizeRedisCommand("   ")).toEqual([]);
  });

  it("encodes commands into RESP2 arrays", () => {
    const encoded = encodeRespCommand(["SET", "greeting", "hi!"]).toString("utf8");
    expect(encoded).toBe("*3\r\n$3\r\nSET\r\n$8\r\ngreeting\r\n$3\r\nhi!\r\n");
  });

  it("parses all RESP2 frame types and handles incomplete TCP chunks safely", () => {
    expect(parseRespFrame(Buffer.from("+PONG\r\n"))?.value).toEqual({ kind: "status", text: "PONG" });
    expect(parseRespFrame(Buffer.from("-ERR unknown\r\n"))?.value).toEqual({ kind: "error", message: "ERR unknown" });
    expect(parseRespFrame(Buffer.from(":42\r\n"))?.value).toEqual({ kind: "integer", value: 42 });
    expect(parseRespFrame(Buffer.from("$-1\r\n"))?.value).toEqual({ kind: "null" });
    expect(parseRespFrame(Buffer.from("$5\r\nhello\r\n"))?.value).toEqual({ kind: "string", text: "hello" });

    // Chunked / partial bulk string must return null until full payload arrives
    expect(parseRespFrame(Buffer.from("$10\r\nhello"))).toBeNull();

    // Array frame
    const arr = parseRespFrame(Buffer.from("*2\r\n$7\r\ncounter\r\n$8\r\ngreeting\r\n"));
    expect(arr?.value).toEqual({
      kind: "array",
      items: [
        { kind: "string", text: "counter" },
        { kind: "string", text: "greeting" },
      ],
    });
    expect(formatRespValue(arr!.value)).toBe('1) "counter"\n2) "greeting"');
    expect(formatRespValue({ kind: "integer", value: 3 })).toBe("(integer) 3");
    expect(formatRespValue({ kind: "null" })).toBe("(nil)");
    expect(formatRespValue({ kind: "error", message: "ERR nope" })).toBe("(error) ERR nope");
  });
});

describe("ElastiCache status indicators & validators", () => {
  it("maps statuses and validates forms", () => {
    expect(cacheStatusIndicator("available")).toEqual({ type: "success", label: "Available" });
    expect(cacheStatusIndicator("creating").type).toBe("in-progress");
    expect(cacheStatusIndicator("deleting").type).toBe("stopped");
    expect(cacheStatusIndicator("failed").type).toBe("error");

    expect(createCacheFormError({ id: "", engine: "valkey", mode: "cluster" })).toBeTruthy();
    expect(createCacheFormError({ id: "Bad_Name", engine: "valkey", mode: "cluster" })).toBeTruthy();
    expect(createCacheFormError({ id: "mc-cache", engine: "memcached", mode: "serverless" })).toBeTruthy();
    expect(createCacheFormError({ id: "app-valkey", engine: "valkey", mode: "cluster", numNodes: 2 })).toBeNull();

    expect(subnetGroupFormError({ name: "sg1", description: "desc", subnetIds: [] })).toBeTruthy();
    expect(subnetGroupFormError({ name: "sg1", description: "desc", subnetIds: ["subnet-1"] })).toBeNull();
    expect(parameterGroupFormError({ name: "pg1", family: "valkey8", description: "desc" })).toBeNull();
    expect(snapshotFormError({ name: "snap-1", sourceId: "app-valkey" })).toBeNull();
  });
});
