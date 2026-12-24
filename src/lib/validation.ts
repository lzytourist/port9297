/** Validation rules shared by the forms (instant feedback) and the API routes (enforcement). */

/** S3 general purpose bucket naming rules. Returns an error message, or null if valid. */
export function bucketNameError(name: string): string | null {
  if (name.length < 3 || name.length > 63) return "Bucket names must be 3 to 63 characters long.";
  if (!/^[a-z0-9.-]+$/.test(name)) {
    return "Bucket names can use only lowercase letters, numbers, dots (.) and hyphens (-).";
  }
  if (!/^[a-z0-9].*[a-z0-9]$/.test(name)) return "Bucket names must begin and end with a letter or number.";
  if (name.includes("..")) return "Bucket names can't contain two dots in a row.";
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(name)) return "Bucket names can't look like an IP address.";
  if (name.startsWith("xn--") || name.startsWith("sthree-")) {
    return 'Bucket names can\'t start with "xn--" or "sthree-".';
  }
  if (name.endsWith("-s3alias") || name.endsWith("--ol-s3")) {
    return 'Bucket names can\'t end with "-s3alias" or "--ol-s3".';
  }
  return null;
}

/** S3 object keys: 1 to 1024 bytes of UTF-8. */
export function objectKeyError(key: string): string | null {
  const bytes = new TextEncoder().encode(key).length;
  if (bytes === 0) return "Enter a name.";
  if (bytes > 1024) return "Object keys can be at most 1,024 bytes long.";
  return null;
}

/** Folder names in the S3 console: no slashes inside. */
export function folderNameError(name: string): string | null {
  if (!name) return "Enter a folder name.";
  if (name.includes("/")) return 'Folder names can\'t contain "/".';
  return objectKeyError(name);
}
