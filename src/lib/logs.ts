/** CloudWatch Logs helpers shared by pages and routes. */

/** Retention values CloudWatch Logs accepts, in days. */
export const RETENTION_DAYS = [
  1, 3, 5, 7, 14, 30, 60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288, 3653,
];

export function retentionLabel(days?: number): string {
  if (!days) return "Never expire";
  if (days % 365 === 0 || days === 731 || days === 1096 || days === 1827) {
    const years = Math.round(days / 365);
    return `${years} year${years === 1 ? "" : "s"}`;
  }
  if (days >= 30 && days % 30 === 0) return `${days / 30} month${days === 30 ? "" : "s"}`;
  return `${days} day${days === 1 ? "" : "s"}`;
}

export function logGroupNameError(name: string): string | null {
  if (!name) return "Enter a log group name.";
  if (name.length > 512) return "Log group names can be at most 512 characters long.";
  if (!/^[.\-_/#A-Za-z0-9]+$/.test(name)) return "Use only letters, numbers and . - _ / #";
  return null;
}

export const TIME_RANGES = [
  { value: "5m", label: "Last 5 minutes", ms: 5 * 60_000 },
  { value: "1h", label: "Last hour", ms: 3_600_000 },
  { value: "1d", label: "Last day", ms: 86_400_000 },
  { value: "1w", label: "Last week", ms: 7 * 86_400_000 },
  { value: "all", label: "All time", ms: 0 },
] as const;

export const groupHref = (name: string) => `/logs/groups/details?name=${encodeURIComponent(name)}`;
export const streamHref = (group: string, stream: string) =>
  `/logs/groups/stream?group=${encodeURIComponent(group)}&stream=${encodeURIComponent(stream)}`;
