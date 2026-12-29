/**
 * Shared types, RESP2 wire-protocol codec, command tokenizer, status indicators,
 * and form validators for Amazon ElastiCache (Valkey, Redis OSS, and Memcached).
 * Pure functions: safe in browser and server.
 */

export interface TagPair {
  key: string;
  value: string;
}

export const ELASTICACHE_ENGINES = ["valkey", "redis", "memcached"] as const;
export type ElastiCacheEngine = (typeof ELASTICACHE_ENGINES)[number];

export const CACHE_NODE_TYPES = [
  "cache.t4g.micro",
  "cache.t4g.small",
  "cache.t3.micro",
  "cache.t3.small",
  "cache.t3.medium",
  "cache.m6g.large",
  "cache.r6g.large",
] as const;

export const PARAMETER_GROUP_FAMILIES = [
  "valkey9",
  "valkey8",
  "valkey7",
  "redis7",
  "redis6.x",
  "memcached1.6",
] as const;

export const QUICK_RESP_COMMANDS: { label: string; command: string }[] = [
  { label: "PING", command: "PING" },
  { label: "SET greeting", command: 'SET greeting "Hello Port9297!"' },
  { label: "GET greeting", command: "GET greeting" },
  { label: "INCR visits", command: "INCR visits" },
  { label: "KEYS *", command: "KEYS *" },
  { label: "DBSIZE", command: "DBSIZE" },
  { label: "INFO", command: "INFO" },
];

export type CacheKind = "replication-group" | "serverless" | "cache-cluster";

export interface CacheEndpoint {
  address: string;
  port: number;
}

export interface ElasticacheResourceItem {
  kind: CacheKind;
  id: string;
  arn: string;
  engine: string;
  engineVersion: string;
  status: string;
  description: string;
  nodeType?: string;
  nodeCount: number;
  primaryEndpoint?: CacheEndpoint;
  readerEndpoint?: CacheEndpoint;
  multiAz?: string;
  automaticFailover?: string;
  transitEncryption?: boolean;
  atRestEncryption?: boolean;
  snapshotRetentionLimit: number;
  subnetGroupName?: string;
  securityGroupIds: string[];
  createdAt?: string;
  memberClusters: string[];
  tags: TagPair[];
}

export interface CacheSnapshotItem {
  name: string;
  status: string;
  sourceId: string;
  engine: string;
  engineVersion: string;
  nodeType?: string;
  createdAt?: string;
  arn?: string;
  isServerless: boolean;
}

export interface CacheSubnetGroupItem {
  name: string;
  description: string;
  vpcId: string;
  subnetIds: string[];
  arn?: string;
}

export interface CacheParameterGroupItem {
  name: string;
  family: string;
  description: string;
  isGlobal?: boolean;
  arn?: string;
}

export interface ElasticacheEventItem {
  date?: string;
  sourceId: string;
  sourceType: string;
  message: string;
}

export type RespValue =
  | { kind: "status"; text: string }
  | { kind: "error"; message: string }
  | { kind: "integer"; value: number }
  | { kind: "string"; text: string }
  | { kind: "null" }
  | { kind: "array"; items: RespValue[] };

export interface CommandExecutionResult {
  command: string;
  args: string[];
  target: "primary" | "reader";
  endpoint: string;
  durationMs: number;
  result: RespValue;
  formatted: string;
  isError: boolean;
}

// ---------- RESP2 Command Tokenizer, Encoder & Frame Parser ----------

/**
 * Splits a Redis/Valkey CLI line into arguments, respecting single/double quotes and backslash escapes.
 * Example: `SET greeting "Hello Port9297!"` -> `["SET", "greeting", "Hello Port9297!"]`.
 */
export function tokenizeRedisCommand(line: string): string[] {
  const args: string[] = [];
  let current = "";
  let inToken = false;
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === "\\" && i + 1 < line.length) {
        const next = line[++i];
        current += next === "n" ? "\n" : next === "r" ? "\r" : next === "t" ? "\t" : next;
      } else if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      inToken = true;
    } else if (/\s/.test(ch)) {
      if (inToken) {
        args.push(current);
        current = "";
        inToken = false;
      }
    } else if (ch === "\\" && i + 1 < line.length) {
      current += line[++i];
      inToken = true;
    } else {
      current += ch;
      inToken = true;
    }
  }
  if (inToken) args.push(current);
  return args;
}

/** Encodes a command array into RESP2 wire format (`*N\r\n$len\r\narg\r\n...`). */
export function encodeRespCommand(args: string[]): Buffer {
  const parts: Buffer[] = [Buffer.from(`*${args.length}\r\n`, "utf8")];
  for (const arg of args) {
    const body = Buffer.from(arg, "utf8");
    parts.push(Buffer.from(`$${body.length}\r\n`, "utf8"), body, Buffer.from("\r\n", "utf8"));
  }
  return Buffer.concat(parts);
}

/**
 * Parses a single complete RESP2 frame starting at `offset`.
 * Returns `null` if the buffer does not yet hold the complete frame (so TCP chunking works safely).
 */
export function parseRespFrame(buf: Buffer, offset = 0): { value: RespValue; nextOffset: number } | null {
  if (offset >= buf.length) return null;
  const lineEnd = buf.indexOf("\r\n", offset);
  if (lineEnd === -1) return null;

  const prefix = buf[offset];
  const header = buf.subarray(offset + 1, lineEnd).toString("utf8");
  const afterHeader = lineEnd + 2;

  // Simple String: +OK\r\n
  if (prefix === 0x2b) {
    return { value: { kind: "status", text: header }, nextOffset: afterHeader };
  }
  // Error: -ERR ...\r\n
  if (prefix === 0x2d) {
    return { value: { kind: "error", message: header }, nextOffset: afterHeader };
  }
  // Integer: :42\r\n
  if (prefix === 0x3a) {
    return { value: { kind: "integer", value: Number(header) }, nextOffset: afterHeader };
  }
  // Bulk String: $len\r\n<bytes>\r\n or $-1\r\n
  if (prefix === 0x24) {
    const len = Number(header);
    if (!Number.isInteger(len)) return { value: { kind: "error", message: `Invalid bulk length: ${header}` }, nextOffset: afterHeader };
    if (len < 0) return { value: { kind: "null" }, nextOffset: afterHeader };
    const end = afterHeader + len;
    if (buf.length < end + 2) return null; // wait for more TCP bytes
    const text = buf.subarray(afterHeader, end).toString("utf8");
    return { value: { kind: "string", text }, nextOffset: end + 2 };
  }
  // Array: *count\r\n<items...> or *-1\r\n
  if (prefix === 0x2a) {
    const count = Number(header);
    if (!Number.isInteger(count)) return { value: { kind: "error", message: `Invalid array count: ${header}` }, nextOffset: afterHeader };
    if (count < 0) return { value: { kind: "null" }, nextOffset: afterHeader };
    const items: RespValue[] = [];
    let cursor = afterHeader;
    for (let i = 0; i < count; i++) {
      const parsed = parseRespFrame(buf, cursor);
      if (!parsed) return null;
      items.push(parsed.value);
      cursor = parsed.nextOffset;
    }
    return { value: { kind: "array", items }, nextOffset: cursor };
  }

  return { value: { kind: "error", message: `Unsupported RESP prefix byte 0x${prefix.toString(16)}` }, nextOffset: afterHeader };
}

/** Formats a parsed RESP value in readable `redis-cli` style. */
export function formatRespValue(v: RespValue, indent = ""): string {
  switch (v.kind) {
    case "status":
      return v.text;
    case "error":
      return `(error) ${v.message}`;
    case "integer":
      return `(integer) ${v.value}`;
    case "null":
      return "(nil)";
    case "string":
      return v.text.includes("\n") ? v.text : JSON.stringify(v.text);
    case "array":
      if (v.items.length === 0) return "(empty array)";
      return v.items
        .map((item, idx) => `${indent}${idx + 1}) ${formatRespValue(item, `${indent}   `)}`)
        .join("\n");
  }
}

// ---------- Status Indicators & Validators ----------

export function cacheStatusIndicator(status: string): {
  type: "success" | "in-progress" | "stopped" | "error" | "pending";
  label: string;
} {
  const s = (status || "").toLowerCase();
  if (s === "available" || s === "active") return { type: "success", label: "Available" };
  if (s === "creating" || s === "modifying" || s === "snapshotting" || s === "rebooting") {
    return { type: "in-progress", label: s.charAt(0).toUpperCase() + s.slice(1) };
  }
  if (s === "deleting" || s === "deleted") return { type: "stopped", label: s.charAt(0).toUpperCase() + s.slice(1) };
  if (s === "failed" || s === "create-failed" || s === "incompatible-network") {
    return { type: "error", label: status };
  }
  return { type: "pending", label: status || "Unknown" };
}

const CACHE_ID_RE = /^[a-z][a-z0-9-]{0,39}$/;

export function createCacheFormError(input: {
  id: string;
  engine: ElastiCacheEngine;
  mode: "serverless" | "cluster";
  numNodes?: number;
}): string | null {
  const id = input.id.trim();
  if (!id) return "Enter a cache name.";
  if (!CACHE_ID_RE.test(id) || id.includes("--") || id.endsWith("-")) {
    return "Cache name must start with a lowercase letter, contain only lowercase letters, digits, or single hyphens, and be at most 40 characters.";
  }
  if (input.mode === "serverless" && input.engine === "memcached") {
    return "Serverless deployment supports Valkey and Redis OSS. Choose Node-based cluster for Memcached.";
  }
  if (input.mode === "cluster" && input.numNodes !== undefined && (input.numNodes < 1 || input.numNodes > 6)) {
    return "Number of nodes must be between 1 and 6.";
  }
  return null;
}

export function subnetGroupFormError(input: { name: string; description: string; subnetIds: string[] }): string | null {
  if (!input.name.trim()) return "Enter a subnet group name.";
  if (!/^[a-z0-9-]+$/i.test(input.name.trim())) return "Subnet group name may contain only letters, numbers, and hyphens.";
  if (!input.description.trim()) return "Enter a description.";
  if (input.subnetIds.length === 0) return "Select at least one subnet.";
  return null;
}

export function parameterGroupFormError(input: { name: string; family: string; description: string }): string | null {
  if (!input.name.trim()) return "Enter a parameter group name.";
  if (!/^[a-z][a-z0-9-]{0,62}$/i.test(input.name.trim())) {
    return "Parameter group name must start with a letter and contain only letters, numbers, and hyphens.";
  }
  if (!input.family.trim()) return "Select a parameter group family.";
  if (!input.description.trim()) return "Enter a description.";
  return null;
}

export function snapshotFormError(input: { name: string; sourceId: string }): string | null {
  if (!input.name.trim()) return "Enter a snapshot name.";
  if (!/^[a-z][a-z0-9-]{0,62}$/i.test(input.name.trim())) {
    return "Snapshot name must start with a letter and contain only letters, numbers, and hyphens.";
  }
  if (!input.sourceId.trim()) return "Select a source cache.";
  return null;
}
