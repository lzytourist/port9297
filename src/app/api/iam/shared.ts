import { HttpError } from "@/server/http";
import { policyArnParam } from "@/server/services/iam";

/** Optional list of policy ARNs to attach when creating a user or role. */
export function policyArns(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 20) throw new HttpError(400, "InvalidPolicyArns", "Choose at most 20 policies.");
  return value.map(policyArnParam);
}

export function optionalDescription(value: unknown): string | undefined {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || value.length > 1000) {
    throw new HttpError(400, "InvalidDescription", "Descriptions can be at most 1000 characters.");
  }
  return value;
}
