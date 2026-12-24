import { HttpError, readJson, route, targetOf } from "@/server/http";
import { executeStatement } from "@/server/services/dynamodb-extras";

/** Runs one PartiQL statement. Body: `{ statement, nextToken? }`. */
export const POST = route(async (request) => {
  const { statement, nextToken } = await readJson<{ statement?: unknown; nextToken?: unknown }>(request);
  if (typeof statement !== "string" || !statement.trim()) throw new HttpError(400, "EmptyStatement", "Enter a PartiQL statement.");
  if (statement.length > 8192) throw new HttpError(400, "StatementTooLong", "Statements can be at most 8192 characters.");
  return Response.json(await executeStatement(targetOf(request), statement, typeof nextToken === "string" ? nextToken : undefined));
});
