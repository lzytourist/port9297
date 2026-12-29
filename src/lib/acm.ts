/**
 * Shared types, status indicators, Route 53 zone matcher, and validators for
 * AWS Certificate Manager (ACM). Pure functions: safe in browser and server.
 */

export interface TagPair {
  key: string;
  value: string;
}

export const ACM_KEY_ALGORITHMS = [
  "RSA_2048",
  "RSA_3072",
  "RSA_4096",
  "EC_prime256v1",
  "EC_secp384r1",
] as const;

export type AcmKeyAlgorithm = (typeof ACM_KEY_ALGORITHMS)[number];

export const ACM_VALIDATION_METHODS = ["DNS", "EMAIL"] as const;
export type AcmValidationMethod = (typeof ACM_VALIDATION_METHODS)[number];

export interface DomainValidationItem {
  domainName: string;
  validationDomain?: string;
  validationStatus: string;
  validationMethod: string;
  cnameName?: string;
  cnameValue?: string;
  matchedZoneId?: string;
  matchedZoneName?: string;
}

export interface CertificateSummaryItem {
  arn: string;
  id: string;
  domainName: string;
  subjectAlternativeNames: string[];
  status: string;
  type: string;
  keyAlgorithm: string;
  inUse: boolean;
  inUseByCount: number;
  createdAt?: string;
  issuedAt?: string;
  notBefore?: string;
  notAfter?: string;
  renewalEligibility?: string;
}

export interface CertificateDetails extends CertificateSummaryItem {
  issuer?: string;
  subject?: string;
  serial?: string;
  signatureAlgorithm?: string;
  inUseBy: string[];
  domainValidations: DomainValidationItem[];
  transparencyLogging: boolean;
  certificatePem?: string;
  certificateChainPem?: string;
  tags: TagPair[];
}

export function certIdFromArn(arn: string): string {
  const idx = arn.lastIndexOf(":certificate/");
  return idx >= 0 ? arn.slice(idx + ":certificate/".length) : arn;
}

export function acmStatusIndicator(status: string): {
  type: "success" | "pending" | "warning" | "error" | "stopped";
  label: string;
} {
  const s = (status || "").toUpperCase();
  if (s === "ISSUED" || s === "SUCCESS") return { type: "success", label: s === "SUCCESS" ? "Success" : "Issued" };
  if (s === "PENDING_VALIDATION") return { type: "pending", label: "Pending validation" };
  if (s === "EXPIRED" || s === "VALIDATION_TIMED_OUT" || s === "FAILED") {
    return { type: "error", label: s.replaceAll("_", " ") };
  }
  if (s === "REVOKED" || s === "INACTIVE") {
    return { type: "stopped", label: s.charAt(0) + s.slice(1).toLowerCase() };
  }
  return { type: "warning", label: status || "Unknown" };
}

/**
 * Matches a certificate domain (including wildcards like `*.app.local`) to the most specific
 * Route 53 hosted zone, preferring public zones over private zones on equal suffix length.
 */
export function matchHostedZoneForDomain<T extends { id: string; name: string; privateZone?: boolean }>(
  domain: string,
  zones: T[],
): T | null {
  const normalized = domain.trim().toLowerCase().replace(/^\*\./, "").replace(/\.$/, "");
  if (!normalized) return null;

  const matches = zones
    .map((zone) => ({
      zone,
      normZone: zone.name.trim().toLowerCase().replace(/\.$/, ""),
    }))
    .filter(({ normZone }) => Boolean(normZone) && (normalized === normZone || normalized.endsWith(`.${normZone}`)))
    .sort((a, b) => {
      if (b.normZone.length !== a.normZone.length) return b.normZone.length - a.normZone.length;
      return Number(Boolean(a.zone.privateZone)) - Number(Boolean(b.zone.privateZone));
    });

  return matches[0]?.zone ?? null;
}

const DOMAIN_RE = /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

export function isValidCertDomain(domain: string): boolean {
  const clean = domain.trim().replace(/\.$/, "");
  if (!clean || clean.length > 253) return false;
  return DOMAIN_RE.test(clean);
}

export function requestCertificateError(input: {
  domainName: string;
  subjectAlternativeNames: string[];
}): string | null {
  const primary = input.domainName.trim();
  if (!primary) return "Enter a fully qualified domain name (for example, cdn.example.com).";
  if (!isValidCertDomain(primary)) {
    return `Domain "${primary}" must be a valid domain name or wildcard (for example, *.example.com).`;
  }
  for (const san of input.subjectAlternativeNames) {
    const clean = san.trim();
    if (!clean) continue;
    if (!isValidCertDomain(clean)) {
      return `Additional domain "${clean}" is not a valid domain name or wildcard.`;
    }
  }
  return null;
}

export function importCertificateError(input: {
  certificatePem: string;
  privateKeyPem: string;
}): string | null {
  if (!input.certificatePem.includes("-----BEGIN CERTIFICATE-----")) {
    return "Certificate body must be a PEM-encoded X.509 certificate (-----BEGIN CERTIFICATE-----).";
  }
  if (!/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(input.privateKeyPem)) {
    return "Certificate private key must be PEM-encoded (-----BEGIN PRIVATE KEY-----).";
  }
  return null;
}
