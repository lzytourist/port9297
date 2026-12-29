import "server-only";
import {
  ACM_KEY_ALGORITHMS,
  ACM_VALIDATION_METHODS,
  importCertificateError,
  requestCertificateError,
  type AcmKeyAlgorithm,
  type AcmValidationMethod,
  type TagPair,
} from "@/lib/acm";
import { HttpError } from "@/server/http";
import { obj } from "@/server/routes/sqs";

export { obj };

const bad = (message: string) => new HttpError(400, "ValidationException", message);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const check = <T,>(value: T, problem: string | null): T => {
  if (problem) throw bad(problem);
  return value;
};

const VALID_ALGS = new Set<string>(ACM_KEY_ALGORITHMS);
const VALID_METHODS = new Set<string>(ACM_VALIDATION_METHODS);

export function queryParam(request: Request, key: string, label: string): string {
  const val = new URL(request.url).searchParams.get(key)?.trim() ?? "";
  if (!val) throw bad(`Specify ${label}.`);
  return val;
}

export function tagsParam(v: unknown): TagPair[] {
  return (Array.isArray(v) ? v : [])
    .map((x) => ({ key: str(obj(x).key).trim(), value: str(obj(x).value) }))
    .filter((t) => Boolean(t.key));
}

export function requestCertParam(v: unknown) {
  const x = obj(v);
  const domainName = str(x.domainName).trim();
  const subjectAlternativeNames = (Array.isArray(x.subjectAlternativeNames) ? x.subjectAlternativeNames : [])
    .filter((s): s is string => typeof s === "string")
    .map((s) => s.trim())
    .filter(Boolean);

  check(domainName, requestCertificateError({ domainName, subjectAlternativeNames }));

  const methodRaw = str(x.validationMethod).toUpperCase();
  const validationMethod: AcmValidationMethod = VALID_METHODS.has(methodRaw)
    ? (methodRaw as AcmValidationMethod)
    : "DNS";

  const algRaw = str(x.keyAlgorithm);
  const keyAlgorithm: AcmKeyAlgorithm = VALID_ALGS.has(algRaw) ? (algRaw as AcmKeyAlgorithm) : "RSA_2048";

  return {
    domainName,
    subjectAlternativeNames,
    validationMethod,
    keyAlgorithm,
    transparencyLogging: x.transparencyLogging !== false,
    tags: tagsParam(x.tags),
  };
}

export function importCertParam(v: unknown) {
  const x = obj(v);
  const certificatePem = str(x.certificatePem).trim();
  const privateKeyPem = str(x.privateKeyPem).trim();
  const certificateChainPem = str(x.certificateChainPem).trim() || undefined;
  const certificateArn = str(x.certificateArn).trim() || undefined;

  check(certificatePem, importCertificateError({ certificatePem, privateKeyPem }));

  return {
    certificatePem,
    privateKeyPem,
    certificateChainPem,
    certificateArn,
    tags: tagsParam(x.tags),
  };
}
