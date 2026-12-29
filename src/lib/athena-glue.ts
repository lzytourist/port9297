/**
 * Shared types, SerDe presets, result set parser, S3 link builder, starter SQL queries,
 * and validators for Amazon Athena and AWS Glue Data Catalog. Pure functions: safe in browser & server.
 */

export interface TagPair {
  key: string;
  value: string;
}

export type GlueTableFormat = "csv" | "tsv" | "json" | "parquet";

export const GLUE_COLUMN_TYPES = [
  "string",
  "int",
  "bigint",
  "double",
  "boolean",
  "date",
  "timestamp",
] as const;

export const GLUE_TABLE_FORMATS: { value: GlueTableFormat; label: string; description: string }[] = [
  {
    value: "csv",
    label: "CSV (Comma-separated)",
    description: "LazySimpleSerDe with comma (or custom) delimiter.",
  },
  {
    value: "tsv",
    label: "TSV (Tab-separated)",
    description: "LazySimpleSerDe with tab delimiter.",
  },
  {
    value: "json",
    label: "JSON Lines (NDJSON)",
    description: "org.openx.data.jsonserde.JsonSerDe (one JSON object per line).",
  },
  {
    value: "parquet",
    label: "Apache Parquet",
    description: "Columnar ParquetHiveSerDe.",
  },
];

export interface GlueColumnDef {
  name: string;
  type: string;
  comment?: string;
}

export interface GlueDatabaseItem {
  name: string;
  description?: string;
  locationUri?: string;
  createdAt?: string;
  tableCount?: number;
  tags?: TagPair[];
}

export interface GluePartitionItem {
  values: string[];
  location: string;
  createdAt?: string;
}

export interface GlueTableItem {
  name: string;
  databaseName: string;
  tableType: string;
  classification: string;
  location: string;
  inputFormat?: string;
  outputFormat?: string;
  serdeLibrary?: string;
  delimiter?: string;
  columns: GlueColumnDef[];
  partitionKeys: GlueColumnDef[];
  updatedAt?: string;
}

export interface GlueTableDetails extends GlueTableItem {
  partitions: GluePartitionItem[];
  parameters: Record<string, string>;
  tags: TagPair[];
}

export interface GlueCrawlerItem {
  name: string;
  role: string;
  databaseName: string;
  s3Targets: string[];
  state: string;
  lastCrawlStatus?: string;
  lastCrawlTime?: string;
  createdAt?: string;
}

export interface GlueJobRunItem {
  id: string;
  jobName: string;
  state: string;
  startedOn?: string;
  executionTimeSeconds: number;
  errorMessage?: string;
}

export interface GlueJobItem {
  name: string;
  description?: string;
  role: string;
  scriptLocation: string;
  glueVersion: string;
  workerType: string;
  numberOfWorkers: number;
  createdAt?: string;
}

export interface AthenaWorkGroupItem {
  name: string;
  state: string;
  description?: string;
  outputLocation?: string;
  enforceWorkGroupConfiguration: boolean;
  publishCloudWatchMetricsEnabled: boolean;
  engineVersion: string;
  createdAt?: string;
  tags?: TagPair[];
}

export interface AthenaQueryExecutionItem {
  id: string;
  query: string;
  workGroup: string;
  database?: string;
  catalog?: string;
  statementType?: string;
  state: string;
  stateChangeReason?: string;
  outputLocation?: string;
  submittedAt?: string;
  completedAt?: string;
  dataScannedBytes: number;
  engineExecutionTimeMs: number;
  totalExecutionTimeMs: number;
}

export interface AthenaParsedResult {
  columns: { name: string; type: string }[];
  rows: (string | null)[][];
  updateCount?: number;
}

export interface AthenaNamedQueryItem {
  id: string;
  name: string;
  description?: string;
  database: string;
  workGroup: string;
  queryString: string;
}

export interface AthenaPreparedStatementItem {
  name: string;
  workGroup: string;
  queryStatement: string;
  description?: string;
  lastModifiedAt?: string;
}

export interface StarterAthenaQuery {
  id: string;
  label: string;
  database: string;
  sql: string;
}

export const STARTER_ATHENA_QUERIES: StarterAthenaQuery[] = [
  {
    id: "revenue-by-customer",
    label: "Revenue by customer (CSV GROUP BY)",
    database: "sample_lake",
    sql: `SELECT customer, COUNT(*) AS order_count, SUM(amount) AS total_spent
FROM orders
GROUP BY customer
ORDER BY total_spent DESC`,
  },
  {
    id: "events-json",
    label: "Inspect JSON events (JSON SerDe)",
    database: "sample_lake",
    sql: `SELECT id, kind, username
FROM events
ORDER BY id`,
  },
  {
    id: "create-paid-view",
    label: "Create a view of paid orders (CREATE VIEW)",
    database: "sample_lake",
    sql: `CREATE OR REPLACE VIEW paid_orders AS
SELECT order_id, customer, amount
FROM orders
WHERE status = 'paid'`,
  },
  {
    id: "join-orders-events",
    label: "Join CSV orders with JSON events",
    database: "sample_lake",
    sql: `SELECT o.order_id, o.customer, o.amount, e.kind AS recent_event
FROM orders o
JOIN events e ON LOWER(o.customer) LIKE CONCAT(e.username, '%')
ORDER BY o.order_id`,
  },
];

export interface GlueSerdeConfig {
  classification: string;
  inputFormat: string;
  outputFormat: string;
  serdeLibrary: string;
  serdeParams: Record<string, string>;
}

export function buildGlueSerdeConfig(format: GlueTableFormat, delimiter?: string): GlueSerdeConfig {
  if (format === "json") {
    return {
      classification: "json",
      inputFormat: "org.apache.hadoop.mapred.TextInputFormat",
      outputFormat: "org.apache.hadoop.hive.ql.io.HiveIgnoreKeyTextOutputFormat",
      serdeLibrary: "org.openx.data.jsonserde.JsonSerDe",
      serdeParams: {},
    };
  }
  if (format === "parquet") {
    return {
      classification: "parquet",
      inputFormat: "org.apache.hadoop.hive.ql.io.parquet.MapredParquetInputFormat",
      outputFormat: "org.apache.hadoop.hive.ql.io.parquet.MapredParquetOutputFormat",
      serdeLibrary: "org.apache.hadoop.hive.ql.io.parquet.serde.ParquetHiveSerDe",
      serdeParams: {},
    };
  }
  if (format === "tsv") {
    return {
      classification: "tsv",
      inputFormat: "org.apache.hadoop.mapred.TextInputFormat",
      outputFormat: "org.apache.hadoop.hive.ql.io.HiveIgnoreKeyTextOutputFormat",
      serdeLibrary: "org.apache.hadoop.hive.serde2.lazy.LazySimpleSerDe",
      serdeParams: { "field.delim": "\t" },
    };
  }
  return {
    classification: "csv",
    inputFormat: "org.apache.hadoop.mapred.TextInputFormat",
    outputFormat: "org.apache.hadoop.hive.ql.io.HiveIgnoreKeyTextOutputFormat",
    serdeLibrary: "org.apache.hadoop.hive.serde2.lazy.LazySimpleSerDe",
    serdeParams: { "field.delim": delimiter && delimiter.length > 0 ? delimiter : "," },
  };
}

/**
 * Strips the header row Athena returns as `Rows[0]` for SELECT queries while keeping DDL results empty.
 */
export function parseAthenaResultSet(input: {
  columns: { name: string; type: string }[];
  rawRows: (string | null)[][];
}): { columns: { name: string; type: string }[]; rows: (string | null)[][] } {
  const { columns, rawRows } = input;
  if (rawRows.length === 0) return { columns, rows: [] };
  if (
    columns.length > 0 &&
    rawRows[0].length === columns.length &&
    rawRows[0].every((cell, idx) => (cell ?? "") === columns[idx].name)
  ) {
    return { columns, rows: rawRows.slice(1) };
  }
  return { columns, rows: rawRows };
}

/**
 * Maps an `s3://bucket/prefix/or/object` URI to the matching Port9297 S3 console URL.
 */
export function s3ObjectHrefFromUri(s3Uri?: string): string | null {
  if (!s3Uri) return null;
  const match = /^s3:\/\/([^/]+)(?:\/(.*))?$/i.exec(s3Uri.trim());
  if (!match) return null;
  const bucket = match[1];
  const key = match[2] ?? "";
  if (!key || key.endsWith("/")) {
    return `/s3/buckets/${encodeURIComponent(bucket)}`;
  }
  return `/s3/buckets/${encodeURIComponent(bucket)}/object?key=${encodeURIComponent(key)}`;
}

export function athenaQueryStateIndicator(state: string): {
  type: "success" | "in-progress" | "pending" | "error" | "stopped";
  label: string;
} {
  const s = (state || "").toUpperCase();
  if (s === "SUCCEEDED") return { type: "success", label: "Succeeded" };
  if (s === "RUNNING") return { type: "in-progress", label: "Running" };
  if (s === "QUEUED") return { type: "pending", label: "Queued" };
  if (s === "FAILED") return { type: "error", label: "Failed" };
  if (s === "CANCELLED") return { type: "stopped", label: "Cancelled" };
  return { type: "pending", label: state || "Unknown" };
}

export function glueStateIndicator(state: string): {
  type: "success" | "in-progress" | "pending" | "error" | "stopped" | "warning";
  label: string;
} {
  const s = (state || "").toUpperCase();
  if (s === "READY" || s === "SUCCEEDED" || s === "ENABLED") {
    return { type: "success", label: s.charAt(0) + s.slice(1).toLowerCase() };
  }
  if (s === "RUNNING" || s === "STARTING" || s === "STOPPING") {
    return { type: "in-progress", label: s.charAt(0) + s.slice(1).toLowerCase() };
  }
  if (s === "FAILED" || s === "ERROR" || s === "TIMEOUT") {
    return { type: "error", label: s.charAt(0) + s.slice(1).toLowerCase() };
  }
  if (s === "STOPPED" || s === "DISABLED" || s === "CANCELLED") {
    return { type: "stopped", label: s.charAt(0) + s.slice(1).toLowerCase() };
  }
  return { type: "pending", label: state || "Unknown" };
}

const GLUE_ID_RE = /^[a-z0-9_][a-z0-9_-]{0,254}$/i;
const S3_URI_RE = /^s3:\/\/[a-z0-9][a-z0-9.-]{1,61}[a-z0-9](?:\/.*)?$/i;
const WG_NAME_RE = /^[a-zA-Z0-9._-]{1,128}$/;

export function glueIdentifierError(name: string, label = "Name"): string | null {
  const clean = name.trim();
  if (!clean) return `Enter a ${label.toLowerCase()}.`;
  if (!GLUE_ID_RE.test(clean)) {
    return `${label} must start with a letter, digit, or underscore and use only letters, digits, underscores, or hyphens.`;
  }
  return null;
}

export function glueTableFormError(input: {
  databaseName: string;
  name: string;
  location: string;
  columns: GlueColumnDef[];
}): string | null {
  if (!input.databaseName.trim()) return "Choose a Glue database.";
  const nameErr = glueIdentifierError(input.name, "Table name");
  if (nameErr) return nameErr;
  const loc = input.location.trim();
  if (!loc) return "Specify an Amazon S3 data location (for example, s3://my-bucket/orders/).";
  if (!S3_URI_RE.test(loc)) return `Location "${loc}" must be a valid s3://bucket/prefix URI.`;
  const validCols = input.columns.filter((c) => c.name.trim());
  if (validCols.length === 0) return "Define at least one column.";
  const seen = new Set<string>();
  for (const col of validCols) {
    const colErr = glueIdentifierError(col.name, "Column name");
    if (colErr) return colErr;
    if (!col.type.trim()) return `Choose a data type for column "${col.name}".`;
    const key = col.name.trim().toLowerCase();
    if (seen.has(key)) return `Duplicate column name "${col.name}".`;
    seen.add(key);
  }
  return null;
}

export function glueCrawlerFormError(input: {
  name: string;
  databaseName: string;
  s3Target: string;
}): string | null {
  const nameErr = glueIdentifierError(input.name, "Crawler name");
  if (nameErr) return nameErr;
  if (!input.databaseName.trim()) return "Choose a target Glue database.";
  const target = input.s3Target.trim();
  if (!target || !S3_URI_RE.test(target)) {
    return "Specify a valid S3 target path (for example, s3://my-bucket/prefix/).";
  }
  return null;
}

export function glueJobFormError(input: {
  name: string;
  scriptLocation: string;
}): string | null {
  const nameErr = glueIdentifierError(input.name, "Job name");
  if (nameErr) return nameErr;
  const loc = input.scriptLocation.trim();
  if (!loc || !S3_URI_RE.test(loc)) {
    return "Specify a valid S3 script location (for example, s3://my-bucket/scripts/etl.py).";
  }
  return null;
}

export function athenaWorkGroupFormError(input: {
  name: string;
  outputLocation?: string;
}): string | null {
  const name = input.name.trim();
  if (!name) return "Enter a workgroup name.";
  if (!WG_NAME_RE.test(name)) {
    return "Workgroup name must be 1–128 characters using letters, numbers, dots, underscores, or hyphens.";
  }
  const loc = input.outputLocation?.trim();
  if (loc && !S3_URI_RE.test(loc)) {
    return `Output location "${loc}" must be a valid s3://bucket/prefix/ URI.`;
  }
  return null;
}

export function athenaQueryFormError(input: { queryString: string }): string | null {
  if (!input.queryString.trim()) return "Enter a SQL query to execute.";
  return null;
}
