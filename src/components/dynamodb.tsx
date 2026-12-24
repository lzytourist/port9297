"use client";

import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { KEY_TYPES, type KeyAttribute } from "@/lib/dynamodb";

export function keyLabel(key?: KeyAttribute): string {
  return key ? `${key.name} (${KEY_TYPES.find((t) => t.value === key.type)?.label ?? key.type})` : "-";
}

export function TableStatus({ status }: { status?: string }) {
  if (status === "ACTIVE") return <StatusIndicator type="success">Active</StatusIndicator>;
  if (status === "CREATING" || status === "UPDATING") return <StatusIndicator type="in-progress">{status.toLowerCase()}</StatusIndicator>;
  if (status === "DELETING") return <StatusIndicator type="pending">Deleting</StatusIndicator>;
  return <StatusIndicator type="info">{status ?? "Unknown"}</StatusIndicator>;
}
