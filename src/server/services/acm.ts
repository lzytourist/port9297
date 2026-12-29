import "server-only";
import { randomUUID } from "node:crypto";
import {
  AddTagsToCertificateCommand,
  DeleteCertificateCommand,
  DescribeCertificateCommand,
  GetCertificateCommand,
  ImportCertificateCommand,
  ListCertificatesCommand,
  ListTagsForCertificateCommand,
  RemoveTagsFromCertificateCommand,
  RequestCertificateCommand,
  UpdateCertificateOptionsCommand,
  type ACMClient,
  type CertificateDetail,
  type KeyAlgorithm,
  type ValidationMethod,
} from "@aws-sdk/client-acm";
import { ChangeResourceRecordSetsCommand, type Change } from "@aws-sdk/client-route-53";
import {
  certIdFromArn,
  matchHostedZoneForDomain,
  type AcmKeyAlgorithm,
  type AcmValidationMethod,
  type CertificateDetails,
  type CertificateSummaryItem,
  type DomainValidationItem,
  type TagPair,
} from "@/lib/acm";
import { generateSelfSignedPem } from "@/lib/acm-pem";
import { cleanZoneId, ensureTrailingDot } from "@/lib/route53";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import { listHostedZones } from "@/server/services/route53";

export { generateSelfSignedPem };

type Target = { port: number; region: string };

const acm = (t: Target) => getClient("acm", t.port, t.region);
const iso = (d?: Date) => (d ? d.toISOString() : undefined);

const ALL_KEY_TYPES: KeyAlgorithm[] = [
  "RSA_1024",
  "RSA_2048",
  "RSA_3072",
  "RSA_4096",
  "EC_prime256v1",
  "EC_secp384r1",
  "EC_secp521r1",
];

function toSummaryFromDetail(c: CertificateDetail): CertificateSummaryItem {
  const arn = c.CertificateArn ?? "";
  const inUseBy = c.InUseBy ?? [];
  return {
    arn,
    id: certIdFromArn(arn),
    domainName: c.DomainName ?? "",
    subjectAlternativeNames: c.SubjectAlternativeNames ?? (c.DomainName ? [c.DomainName] : []),
    status: c.Status ?? "UNKNOWN",
    type: c.Type ?? "AMAZON_ISSUED",
    keyAlgorithm: c.KeyAlgorithm ?? "RSA-2048",
    inUse: inUseBy.length > 0,
    inUseByCount: inUseBy.length,
    createdAt: iso(c.CreatedAt),
    issuedAt: iso(c.IssuedAt),
    notBefore: iso(c.NotBefore),
    notAfter: iso(c.NotAfter),
    renewalEligibility: c.RenewalEligibility,
  };
}

async function listAllArns(client: ACMClient): Promise<string[]> {
  const arns: string[] = [];
  let nextToken: string | undefined;
  for (;;) {
    const res = await client.send(
      new ListCertificatesCommand({
        Includes: { keyTypes: ALL_KEY_TYPES },
        ...(nextToken ? { NextToken: nextToken } : {}),
      }),
    );
    for (const s of res.CertificateSummaryList ?? []) {
      if (s.CertificateArn) arns.push(s.CertificateArn);
    }
    if (!res.NextToken) break;
    nextToken = res.NextToken;
  }
  return arns;
}

export async function countCertificates(t: Target): Promise<number> {
  return (await listAllArns(await acm(t))).length;
}

export async function listCertificates(t: Target): Promise<CertificateSummaryItem[]> {
  const client = await acm(t);
  const arns = await listAllArns(client);
  const details = await Promise.all(
    arns.map(async (arn) => {
      const res = await client.send(new DescribeCertificateCommand({ CertificateArn: arn })).catch(() => null);
      return res?.Certificate ? toSummaryFromDetail(res.Certificate) : null;
    }),
  );
  return details
    .filter((x): x is CertificateSummaryItem => x !== null)
    .sort((a, b) => a.domainName.localeCompare(b.domainName));
}

async function readTags(client: ACMClient, arn: string): Promise<TagPair[]> {
  try {
    const res = await client.send(new ListTagsForCertificateCommand({ CertificateArn: arn }));
    return (res.Tags ?? [])
      .filter((x) => Boolean(x.Key))
      .map((x) => ({ key: x.Key!, value: x.Value ?? "" }))
      .sort((a, b) => a.key.localeCompare(b.key));
  } catch {
    return [];
  }
}

export async function getCertificate(t: Target, arn: string): Promise<CertificateDetails> {
  const client = await acm(t);
  let desc;
  try {
    desc = await client.send(new DescribeCertificateCommand({ CertificateArn: arn }));
  } catch (err) {
    if ((err as { name?: string }).name === "ResourceNotFoundException") {
      throw new HttpError(404, "ResourceNotFoundException", `Certificate '${arn}' not found.`);
    }
    throw err;
  }
  const c = desc.Certificate;
  if (!c) throw new HttpError(404, "ResourceNotFoundException", `Certificate '${arn}' not found.`);

  const [tags, pemRes, zones] = await Promise.all([
    readTags(client, arn),
    client.send(new GetCertificateCommand({ CertificateArn: arn })).catch(() => null),
    listHostedZones(t).catch(() => []),
  ]);

  const domainValidations: DomainValidationItem[] = (c.DomainValidationOptions ?? []).map((opt) => {
    const domain = opt.DomainName ?? "";
    const matched = matchHostedZoneForDomain(domain, zones);
    return {
      domainName: domain,
      validationDomain: opt.ValidationDomain,
      validationStatus: opt.ValidationStatus ?? "PENDING_VALIDATION",
      validationMethod: opt.ValidationMethod ?? "DNS",
      cnameName: opt.ResourceRecord?.Name,
      cnameValue: opt.ResourceRecord?.Value,
      matchedZoneId: matched?.id,
      matchedZoneName: matched?.name,
    };
  });

  return {
    ...toSummaryFromDetail(c),
    issuer: c.Issuer,
    subject: c.Subject,
    serial: c.Serial,
    signatureAlgorithm: c.SignatureAlgorithm,
    inUseBy: c.InUseBy ?? [],
    domainValidations,
    transparencyLogging: (c.Options?.CertificateTransparencyLoggingPreference ?? "ENABLED") === "ENABLED",
    certificatePem: pemRes?.Certificate,
    certificateChainPem: pemRes?.CertificateChain,
    tags,
  };
}

export async function requestCertificate(
  t: Target,
  input: {
    domainName: string;
    subjectAlternativeNames: string[];
    validationMethod: AcmValidationMethod;
    keyAlgorithm: AcmKeyAlgorithm;
    transparencyLogging: boolean;
    tags: TagPair[];
  },
): Promise<{ arn: string }> {
  const client = await acm(t);
  const sans = input.subjectAlternativeNames
    .map((s) => s.trim())
    .filter((s) => Boolean(s) && s.toLowerCase() !== input.domainName.trim().toLowerCase());

  const res = await client.send(
    new RequestCertificateCommand({
      DomainName: input.domainName.trim(),
      ...(sans.length ? { SubjectAlternativeNames: sans } : {}),
      ValidationMethod: input.validationMethod as ValidationMethod,
      KeyAlgorithm: input.keyAlgorithm as KeyAlgorithm,
      IdempotencyToken: randomUUID().replace(/-/g, "").slice(0, 32),
      Options: {
        CertificateTransparencyLoggingPreference: input.transparencyLogging ? "ENABLED" : "DISABLED",
      },
      ...(input.tags.length ? { Tags: input.tags.map((x) => ({ Key: x.key, Value: x.value })) } : {}),
    }),
  );
  return { arn: res.CertificateArn ?? "" };
}

export async function importCertificate(
  t: Target,
  input: {
    certificatePem: string;
    privateKeyPem: string;
    certificateChainPem?: string;
    certificateArn?: string;
    tags: TagPair[];
  },
): Promise<{ arn: string }> {
  const client = await acm(t);
  const res = await client.send(
    new ImportCertificateCommand({
      Certificate: Buffer.from(input.certificatePem.trim(), "utf8"),
      PrivateKey: Buffer.from(input.privateKeyPem.trim(), "utf8"),
      ...(input.certificateChainPem?.trim()
        ? { CertificateChain: Buffer.from(input.certificateChainPem.trim(), "utf8") }
        : {}),
      ...(input.certificateArn?.trim() ? { CertificateArn: input.certificateArn.trim() } : {}),
      ...(input.tags.length && !input.certificateArn
        ? { Tags: input.tags.map((x) => ({ Key: x.key, Value: x.value })) }
        : {}),
    }),
  );
  return { arn: res.CertificateArn ?? "" };
}

export async function createValidationRecordsInRoute53(
  t: Target,
  arn: string,
): Promise<{ createdCount: number; zonesUpdated: string[] }> {
  const [client, r53Client, zones] = await Promise.all([
    acm(t),
    getClient("route53", t.port, t.region),
    listHostedZones(t),
  ]);
  const desc = await client.send(new DescribeCertificateCommand({ CertificateArn: arn }));
  const opts = desc.Certificate?.DomainValidationOptions ?? [];

  const byZone = new Map<string, { zoneName: string; seen: Set<string>; changes: Change[] }>();
  for (const opt of opts) {
    const rr = opt.ResourceRecord;
    if (!rr?.Name || !rr?.Value) continue;
    const zone = matchHostedZoneForDomain(opt.DomainName ?? rr.Name, zones);
    if (!zone) continue;

    const cleanId = cleanZoneId(zone.id);
    let bucket = byZone.get(cleanId);
    if (!bucket) {
      bucket = { zoneName: zone.name, seen: new Set(), changes: [] };
      byZone.set(cleanId, bucket);
    }
    const cnameName = ensureTrailingDot(rr.Name);
    const cnameValue = ensureTrailingDot(rr.Value);
    const dedupeKey = `${cnameName.toLowerCase()}|${cnameValue.toLowerCase()}`;
    if (bucket.seen.has(dedupeKey)) continue;
    bucket.seen.add(dedupeKey);
    bucket.changes.push({
      Action: "UPSERT",
      ResourceRecordSet: {
        Name: cnameName,
        Type: "CNAME",
        TTL: 60,
        ResourceRecords: [{ Value: cnameValue }],
      },
    });
  }

  if (byZone.size === 0) {
    throw new HttpError(
      400,
      "ValidationException",
      "No matching Route 53 hosted zone was found for this certificate's DNS validation records. Create a hosted zone first.",
    );
  }

  let createdCount = 0;
  const zonesUpdated: string[] = [];
  for (const [zoneId, entry] of byZone.entries()) {
    await r53Client.send(
      new ChangeResourceRecordSetsCommand({
        HostedZoneId: zoneId,
        ChangeBatch: {
          Comment: "ACM DNS validation CNAME records",
          Changes: entry.changes,
        },
      }),
    );
    createdCount += entry.changes.length;
    zonesUpdated.push(entry.zoneName);
  }

  return { createdCount, zonesUpdated };
}

export async function updateCertificateTags(t: Target, arn: string, tags: TagPair[]) {
  const client = await acm(t);
  const current = await readTags(client, arn);
  const nextKeys = new Set(tags.map((x) => x.key));
  const remove = current.filter((x) => !nextKeys.has(x.key));
  if (remove.length) {
    await client.send(
      new RemoveTagsFromCertificateCommand({
        CertificateArn: arn,
        Tags: remove.map((x) => ({ Key: x.key, Value: x.value })),
      }),
    );
  }
  if (tags.length) {
    await client.send(
      new AddTagsToCertificateCommand({
        CertificateArn: arn,
        Tags: tags.map((x) => ({ Key: x.key, Value: x.value })),
      }),
    );
  }
}

export async function updateTransparencyLogging(t: Target, arn: string, enabled: boolean) {
  const client = await acm(t);
  await client.send(
    new UpdateCertificateOptionsCommand({
      CertificateArn: arn,
      Options: {
        CertificateTransparencyLoggingPreference: enabled ? "ENABLED" : "DISABLED",
      },
    }),
  );
}

export async function deleteCertificate(t: Target, arn: string) {
  const client = await acm(t);
  await client.send(new DeleteCertificateCommand({ CertificateArn: arn }));
}
