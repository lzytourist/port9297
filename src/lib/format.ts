/** Formats a byte count the way the console does: "12.0 B", "3.4 KB", "1.2 MB". */
export function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

/** Formats an ISO timestamp in the user's locale, or "-" when missing. */
export function formatDate(iso?: string): string {
  return iso ? new Date(iso).toLocaleString() : "-";
}

/** The last path segment of an S3 key or prefix: "a/b/c.txt" → "c.txt", "a/b/" → "b/". */
export function baseName(keyOrPrefix: string): string {
  const trimmed = keyOrPrefix.endsWith("/") ? keyOrPrefix.slice(0, -1) : keyOrPrefix;
  const name = trimmed.slice(trimmed.lastIndexOf("/") + 1);
  return keyOrPrefix.endsWith("/") ? `${name}/` : name;
}

/** "photo.JPG" → "jpg"; no extension → "-". */
export function fileType(key: string): string {
  const name = baseName(key);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "-";
}
