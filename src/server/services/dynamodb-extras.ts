import "server-only";
import { GetMetricDataCommand, type MetricDataQuery } from "@aws-sdk/client-cloudwatch";
import {
  CreateBackupCommand,
  DeleteBackupCommand,
  DescribeExportCommand,
  DescribeImportCommand,
  ExecuteStatementCommand,
  ExportTableToPointInTimeCommand,
  ImportTableCommand,
  ListBackupsCommand,
  ListExportsCommand,
  ListImportsCommand,
  RestoreTableFromBackupCommand,
  RestoreTableToPointInTimeCommand,
  type BillingMode,
  type InputCompressionType,
  type InputFormat,
  type RestoreTableFromBackupCommandInput,
} from "@aws-sdk/client-dynamodb";
import { ListStreamsCommand } from "@aws-sdk/client-kinesis";
import { DescribeKeyCommand, ListAliasesCommand, ListKeysCommand } from "@aws-sdk/client-kms";
import type { BackupSummary, ExportSummary, ImportSummary, Item, KeyAttribute } from "@/lib/dynamodb";
import { getClient } from "@/server/aws/clients";
import { describeTable, ddb, fromSdkItem, type EncryptionInput } from "@/server/services/dynamodb";
import type { Target } from "@/server/services/s3";

// ---------- Backups ----------

export async function listBackups(t: Target, table?: string): Promise<BackupSummary[]> {
  const client = await ddb(t);
  const out: BackupSummary[] = [];
  let start: string | undefined;
  do {
    const page = await client.send(new ListBackupsCommand({ TableName: table, ExclusiveStartBackupArn: start, BackupType: "ALL" }));
    for (const b of page.BackupSummaries ?? []) {
      out.push({
        arn: b.BackupArn!,
        name: b.BackupName ?? "",
        table: b.TableName ?? "",
        tableArn: b.TableArn,
        status: b.BackupStatus ?? "",
        type: b.BackupType ?? "USER",
        sizeBytes: b.BackupSizeBytes,
        createdAt: b.BackupCreationDateTime?.toISOString(),
        expiresAt: b.BackupExpiryDateTime?.toISOString(),
      });
    }
    start = page.LastEvaluatedBackupArn;
  } while (start);
  return out.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

export async function createBackup(t: Target, table: string, name: string) {
  const { BackupDetails } = await (await ddb(t)).send(new CreateBackupCommand({ TableName: table, BackupName: name }));
  return { arn: BackupDetails?.BackupArn };
}

export async function deleteBackup(t: Target, arn: string) {
  await (await ddb(t)).send(new DeleteBackupCommand({ BackupArn: arn }));
}

export interface RestoreInput {
  target: string;
  /** "Restore the entire table" keeps the indexes; "Restore table without secondary indexes" drops them. */
  withIndexes: boolean;
  /** null: same capacity mode as the source table. */
  billingMode: BillingMode | null;
  read: number;
  write: number;
  /** null: same encryption as the source table. */
  encryption: EncryptionInput | null;
}

function restoreOptions(input: RestoreInput): Partial<RestoreTableFromBackupCommandInput> {
  const throughput = { ReadCapacityUnits: input.read, WriteCapacityUnits: input.write };
  return {
    TargetTableName: input.target,
    BillingModeOverride: input.billingMode ?? undefined,
    ProvisionedThroughputOverride: input.billingMode === "PROVISIONED" ? throughput : undefined,
    GlobalSecondaryIndexOverride: input.withIndexes ? undefined : [],
    LocalSecondaryIndexOverride: input.withIndexes ? undefined : [],
    SSESpecificationOverride: input.encryption
      ? input.encryption.type === "OWNED"
        ? { Enabled: false }
        : { Enabled: true, SSEType: "KMS", KMSMasterKeyId: input.encryption.type === "CUSTOMER_MANAGED" ? input.encryption.keyArn : undefined }
      : undefined,
  };
}

export async function restoreFromBackup(t: Target, backupArn: string, input: RestoreInput) {
  await (await ddb(t)).send(new RestoreTableFromBackupCommand({ BackupArn: backupArn, ...restoreOptions(input) } as RestoreTableFromBackupCommandInput));
}

export async function restoreToPointInTime(t: Target, source: string, time: string | null, input: RestoreInput) {
  await (await ddb(t)).send(
    new RestoreTableToPointInTimeCommand({
      SourceTableName: source,
      UseLatestRestorableTime: time === null,
      RestoreDateTime: time ? new Date(time) : undefined,
      ...restoreOptions(input),
      TargetTableName: input.target,
    }),
  );
}

// ---------- Exports to S3 ----------

export async function listExports(t: Target): Promise<ExportSummary[]> {
  const client = await ddb(t);
  const arns: string[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(new ListExportsCommand({ NextToken: token }));
    arns.push(...(page.ExportSummaries ?? []).map((e) => e.ExportArn!));
    token = page.NextToken;
  } while (token);
  const details = await Promise.all(arns.map((arn) => client.send(new DescribeExportCommand({ ExportArn: arn }))));
  return details
    .map(({ ExportDescription: e }) => ({
      arn: e!.ExportArn!,
      status: e!.ExportStatus ?? "",
      type: e!.ExportType ?? "FULL_EXPORT",
      table: e!.TableArn?.split("/")[1],
      bucket: e!.S3Bucket,
      prefix: e!.S3Prefix,
      format: e!.ExportFormat,
      startedAt: e!.StartTime?.toISOString(),
      endedAt: e!.EndTime?.toISOString(),
      itemCount: e!.ItemCount,
      failure: e!.FailureMessage,
    }))
    .sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? ""));
}

export interface ExportInput {
  table: string;
  bucket: string;
  prefix?: string;
  type: "FULL_EXPORT" | "INCREMENTAL_EXPORT";
  /** Full export: null for "Current time". */
  exportTime: string | null;
  /** Incremental export period. */
  from?: string;
  to?: string;
  viewType?: "NEW_AND_OLD_IMAGES" | "NEW_IMAGE";
  format: "DYNAMODB_JSON" | "ION";
}

export async function exportTable(t: Target, input: ExportInput) {
  const table = await describeTable(t, input.table);
  const { ExportDescription } = await (await ddb(t)).send(
    new ExportTableToPointInTimeCommand({
      TableArn: table.arn,
      S3Bucket: input.bucket,
      S3Prefix: input.prefix || undefined,
      ExportFormat: input.format,
      ExportType: input.type,
      ExportTime: input.type === "FULL_EXPORT" && input.exportTime ? new Date(input.exportTime) : undefined,
      IncrementalExportSpecification:
        input.type === "INCREMENTAL_EXPORT"
          ? { ExportFromTime: new Date(input.from!), ExportToTime: new Date(input.to!), ExportViewType: input.viewType }
          : undefined,
    }),
  );
  return { arn: ExportDescription?.ExportArn };
}

// ---------- Imports from S3 ----------

export async function listImports(t: Target): Promise<ImportSummary[]> {
  const client = await ddb(t);
  const arns: string[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(new ListImportsCommand({ NextToken: token }));
    arns.push(...(page.ImportSummaryList ?? []).map((i) => i.ImportArn!));
    token = page.NextToken;
  } while (token);
  const details = await Promise.all(arns.map((arn) => client.send(new DescribeImportCommand({ ImportArn: arn }))));
  return details
    .map(({ ImportTableDescription: i }) => ({
      arn: i!.ImportArn!,
      status: i!.ImportStatus ?? "",
      table: i!.TableArn?.split("/")[1],
      source: i!.S3BucketSource ? `s3://${i!.S3BucketSource.S3Bucket}/${i!.S3BucketSource.S3KeyPrefix ?? ""}` : undefined,
      format: i!.InputFormat,
      startedAt: i!.StartTime?.toISOString(),
      endedAt: i!.EndTime?.toISOString(),
      importedCount: i!.ImportedItemCount,
      errorCount: i!.ErrorCount,
      failure: i!.FailureMessage,
    }))
    .sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? ""));
}

export interface ImportInput {
  bucket: string;
  prefix: string;
  compression: InputCompressionType;
  format: InputFormat;
  /** CSV only: null reads the header from the file's first line. */
  csvHeader: string[] | null;
  csvDelimiter: string;
  table: string;
  partitionKey: KeyAttribute;
  sortKey?: KeyAttribute;
  billingMode: BillingMode;
  read: number;
  write: number;
}

export async function importTable(t: Target, input: ImportInput) {
  const keys = [input.partitionKey, ...(input.sortKey ? [input.sortKey] : [])];
  const { ImportTableDescription } = await (await ddb(t)).send(
    new ImportTableCommand({
      S3BucketSource: { S3Bucket: input.bucket, S3KeyPrefix: input.prefix || undefined },
      InputCompressionType: input.compression,
      InputFormat: input.format,
      InputFormatOptions:
        input.format === "CSV" ? { Csv: { Delimiter: input.csvDelimiter, HeaderList: input.csvHeader ?? undefined } } : undefined,
      TableCreationParameters: {
        TableName: input.table,
        AttributeDefinitions: keys.map((k) => ({ AttributeName: k.name, AttributeType: k.type })),
        KeySchema: [
          { AttributeName: input.partitionKey.name, KeyType: "HASH" },
          ...(input.sortKey ? [{ AttributeName: input.sortKey.name, KeyType: "RANGE" as const }] : []),
        ],
        BillingMode: input.billingMode,
        ProvisionedThroughput: input.billingMode === "PROVISIONED" ? { ReadCapacityUnits: input.read, WriteCapacityUnits: input.write } : undefined,
      },
    }),
  );
  return { arn: ImportTableDescription?.ImportArn };
}

// ---------- PartiQL ----------

export async function executeStatement(t: Target, statement: string, nextToken?: string) {
  const r = await (await ddb(t)).send(new ExecuteStatementCommand({ Statement: statement, NextToken: nextToken }));
  return { items: (r.Items ?? []).map(fromSdkItem) as Item[], nextToken: r.NextToken };
}

// ---------- Monitor tab metrics ----------

export interface MetricSeries {
  id: string;
  label: string;
  points: { x: string; y: number }[];
}

// A fixed list, always returned in this order: chart colors follow position, so a series keeps its color.
const OPERATIONS = ["GetItem", "PutItem", "UpdateItem", "DeleteItem", "Query", "Scan", "ExecuteStatement"];

/** The metrics behind the console's Monitor tab charts, for the last `hours` hours. */
export async function tableMetrics(t: Target, table: string, hours: number): Promise<Record<string, MetricSeries[]>> {
  const cw = await getClient("cloudwatch", t.port, t.region);
  const period = hours <= 3 ? 60 : hours <= 24 ? 300 : 3600;
  const queries: (MetricDataQuery & { group: string; label: string })[] = [];
  const add = (group: string, label: string, metric: string, stat: string, extra: { Name: string; Value: string }[] = []) =>
    queries.push({
      group,
      label,
      Id: `m${queries.length}`,
      MetricStat: {
        Metric: { Namespace: "AWS/DynamoDB", MetricName: metric, Dimensions: [{ Name: "TableName", Value: table }, ...extra] },
        Period: period,
        Stat: stat,
      },
    });
  add("read", "Consumed", "ConsumedReadCapacityUnits", "Sum");
  add("read", "Provisioned", "ProvisionedReadCapacityUnits", "Average");
  add("write", "Consumed", "ConsumedWriteCapacityUnits", "Sum");
  add("write", "Provisioned", "ProvisionedWriteCapacityUnits", "Average");
  add("throttled", "Read throttled events", "ReadThrottleEvents", "Sum");
  add("throttled", "Write throttled events", "WriteThrottleEvents", "Sum");
  for (const op of OPERATIONS) {
    add("latency", op, "SuccessfulRequestLatency", "Average", [{ Name: "Operation", Value: op }]);
    add("returned", op, "ReturnedItemCount", "Sum", [{ Name: "Operation", Value: op }]);
  }
  const end = new Date();
  const start = new Date(end.getTime() - hours * 3600_000);
  const { MetricDataResults } = await cw.send(
    new GetMetricDataCommand({ StartTime: start, EndTime: end, MetricDataQueries: queries.map((q): MetricDataQuery => ({ Id: q.Id, MetricStat: q.MetricStat })) }),
  );
  const out: Record<string, MetricSeries[]> = { read: [], write: [], throttled: [], latency: [], returned: [] };
  for (const q of queries) {
    const r = MetricDataResults?.find((x) => x.Id === q.Id);
    const points = (r?.Timestamps ?? []).map((ts, i) => ({ x: ts.toISOString(), y: r!.Values![i] })).sort((a, b) => a.x.localeCompare(b.x));
    out[q.group].push({ id: q.Id!, label: q.label, points });
  }
  return out;
}

// ---------- Pickers ----------

export async function listKinesisStreams(t: Target) {
  const { StreamSummaries } = await (await getClient("kinesis", t.port, t.region)).send(new ListStreamsCommand({}));
  return (StreamSummaries ?? []).map((s) => ({ name: s.StreamName!, arn: s.StreamARN!, status: s.StreamStatus ?? "" }));
}

/** Enabled customer managed symmetric encryption keys, with their aliases, for "Stored in your account, and owned and managed by you". */
export async function listCustomerKeys(t: Target) {
  const kms = await getClient("kms", t.port, t.region);
  const [{ Keys }, { Aliases }] = await Promise.all([kms.send(new ListKeysCommand({})), kms.send(new ListAliasesCommand({}))]);
  const described = await Promise.all((Keys ?? []).map((k) => kms.send(new DescribeKeyCommand({ KeyId: k.KeyId! }))));
  return described
    .map((d) => d.KeyMetadata!)
    // Services encrypt only with symmetric encryption keys.
    .filter((m) => m.KeyManager === "CUSTOMER" && m.KeyState === "Enabled" && m.KeySpec === "SYMMETRIC_DEFAULT" && m.KeyUsage === "ENCRYPT_DECRYPT")
    .map((m) => ({
      id: m.KeyId!,
      arn: m.Arn!,
      alias: Aliases?.find((a) => a.TargetKeyId === m.KeyId)?.AliasName,
      description: m.Description,
    }));
}
