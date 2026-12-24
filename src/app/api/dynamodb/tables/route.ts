import { attributeNameError, tableNameError, type KeyAttribute } from "@/lib/dynamodb";
import { HttpError, readJson, route, targetOf } from "@/server/http";
import { createTable, listTables } from "@/server/services/dynamodb";

export const GET = route(async (request) => {
  return Response.json({ tables: await listTables(targetOf(request)) });
});

function keyAttribute(value: unknown, label: string): KeyAttribute {
  const v = value as { name?: unknown; type?: unknown } | undefined;
  if (typeof v?.name !== "string") throw new HttpError(400, "InvalidKey", `Enter the ${label} name.`);
  const problem = attributeNameError(v.name);
  if (problem) throw new HttpError(400, "InvalidKey", `${label}: ${problem}`);
  if (v.type !== "S" && v.type !== "N" && v.type !== "B") {
    throw new HttpError(400, "InvalidKey", `${label}: choose String, Number or Binary.`);
  }
  return { name: v.name, type: v.type };
}

function capacity(value: unknown, label: string): number {
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 40000) {
    throw new HttpError(400, "InvalidCapacity", `${label} must be a whole number from 1 to 40000.`);
  }
  return value as number;
}

/** Body: `{ name, partitionKey: {name, type}, sortKey?, billingMode, readCapacity?, writeCapacity? }`. */
export const POST = route(async (request) => {
  const body = await readJson<Record<string, unknown>>(request);
  const name = typeof body.name === "string" ? body.name : "";
  const problem = tableNameError(name);
  if (problem) throw new HttpError(400, "InvalidTableName", problem);
  const partitionKey = keyAttribute(body.partitionKey, "Partition key");
  const sortKey = body.sortKey ? keyAttribute(body.sortKey, "Sort key") : undefined;
  if (sortKey && sortKey.name === partitionKey.name) {
    throw new HttpError(400, "InvalidKey", "The sort key needs a different name from the partition key.");
  }
  const billingMode = body.billingMode === "PROVISIONED" ? "PROVISIONED" : "PAY_PER_REQUEST";
  await createTable(targetOf(request), {
    name,
    partitionKey,
    sortKey,
    billingMode,
    ...(billingMode === "PROVISIONED"
      ? { readCapacity: capacity(body.readCapacity, "Read capacity"), writeCapacity: capacity(body.writeCapacity, "Write capacity") }
      : {}),
  });
  return Response.json({ name }, { status: 201 });
});
