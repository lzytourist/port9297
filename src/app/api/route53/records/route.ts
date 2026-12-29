import { RECORD_TYPES, type RecordType } from "@/lib/route53";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { existingRecordParam, obj, recordPayloadParam } from "@/server/routes/route53";
import { deleteRecords, saveRecord, testDnsAnswer } from "@/server/services/route53";

const VALID_TYPES = new Set<string>(RECORD_TYPES);

export const POST = route(async (request) => {
  const t = targetOf(request);
  const body = obj(await readJson<unknown>(request));
  const zoneId = typeof body.zoneId === "string" ? body.zoneId.trim() : "";
  if (!zoneId) throw new HttpError(400, "ValidationException", "Specify a hosted zone ID.");

  if (body.action === "save") {
    const zoneName = typeof body.zoneName === "string" ? body.zoneName.trim() : "";
    if (!zoneName) throw new HttpError(400, "ValidationException", "Specify a hosted zone domain name.");
    const record = recordPayloadParam(body.record, zoneName);
    const previous = body.previous ? existingRecordParam(body.previous) : undefined;
    await saveRecord(t, { zoneId, zoneName, record, previous });
    return new Response(null, { status: 204 });
  }

  if (body.action === "delete") {
    const zoneName = typeof body.zoneName === "string" ? body.zoneName.trim() : "";
    const rawList = Array.isArray(body.records) ? body.records : [];
    if (!rawList.length) throw new HttpError(400, "ValidationException", "Select at least one record to delete.");
    await deleteRecords(t, { zoneId, zoneName, records: rawList.map(existingRecordParam) });
    return new Response(null, { status: 204 });
  }

  if (body.action === "test-dns") {
    const recordName = typeof body.recordName === "string" ? body.recordName.trim() : "";
    if (!recordName) throw new HttpError(400, "ValidationException", "Enter a record name to test.");
    const rawType = typeof body.recordType === "string" ? body.recordType.toUpperCase() : "A";
    const recordType: RecordType = VALID_TYPES.has(rawType) ? (rawType as RecordType) : "A";
    const resolverIp = typeof body.resolverIp === "string" ? body.resolverIp.trim() || undefined : undefined;
    return Response.json(await testDnsAnswer(t, { zoneId, recordName, recordType, resolverIp }));
  }

  throw new HttpError(400, "ValidationException", "Unsupported Route 53 records action.");
});
