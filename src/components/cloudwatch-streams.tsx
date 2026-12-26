"use client";

import StatusIndicator from "@cloudscape-design/components/status-indicator";

export function StreamState({ state }: { state: string }) {
  return <StatusIndicator type={state === "running" ? "success" : "stopped"}>{state === "running" ? "Running" : state === "stopped" ? "Stopped" : state}</StatusIndicator>;
}
