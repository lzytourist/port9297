import crypto from "node:crypto";

function derLen(n: number): Buffer {
  if (n < 128) return Buffer.from([n]);
  if (n < 256) return Buffer.from([0x81, n]);
  return Buffer.from([0x82, (n >> 8) & 0xff, n & 0xff]);
}

function tlv(tag: number, body: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
}

function seq(...items: Buffer[]): Buffer {
  return tlv(0x30, Buffer.concat(items));
}

function set(...items: Buffer[]): Buffer {
  return tlv(0x31, Buffer.concat(items));
}

function oid(nums: number[]): Buffer {
  const out = [40 * nums[0] + nums[1]];
  for (const n of nums.slice(2)) {
    const bytes: number[] = [];
    let v = n;
    bytes.unshift(v & 0x7f);
    while ((v = Math.floor(v / 128)) > 0) bytes.unshift((v & 0x7f) | 0x80);
    out.push(...bytes);
  }
  return tlv(0x06, Buffer.from(out));
}

function utf8Str(s: string): Buffer {
  return tlv(0x0c, Buffer.from(s, "utf8"));
}

function utcTime(d: Date): Buffer {
  const stamp = d.toISOString().replace(/[-:T]/g, "").slice(2, 14) + "Z";
  return tlv(0x17, Buffer.from(stamp, "ascii"));
}

function intBuf(b: Buffer): Buffer {
  return tlv(0x02, b[0] & 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b);
}

function bitStr(b: Buffer): Buffer {
  return tlv(0x03, Buffer.concat([Buffer.from([0]), b]));
}

function toPem(label: string, der: Buffer): string {
  const b64 = der.toString("base64").match(/.{1,64}/g)?.join("\n") ?? "";
  return `-----BEGIN ${label}-----\n${b64}\n-----END ${label}-----\n`;
}

/**
 * Generates a valid self-signed RSA-2048 X.509 v3 PEM certificate and PKCS#8 private key
 * purely with `node:crypto` (no external openssl binary required).
 */
export function generateSelfSignedPem(domainName: string, validDays = 365): {
  certificatePem: string;
  privateKeyPem: string;
} {
  const cn = domainName.trim() || "app.local";
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const spki = publicKey.export({ type: "spki", format: "der" }) as Buffer;
  const algSha256Rsa = seq(oid([1, 2, 840, 113549, 1, 1, 11]), Buffer.from([0x05, 0x00]));
  const dn = seq(set(seq(oid([2, 5, 4, 3]), utf8Str(cn))));
  const now = new Date();
  const later = new Date(now.getTime() + validDays * 86_400_000);

  const tbs = seq(
    tlv(0xa0, intBuf(Buffer.from([2]))), // X.509 v3
    intBuf(crypto.randomBytes(16)),
    algSha256Rsa,
    dn,
    seq(utcTime(now), utcTime(later)),
    dn,
    spki,
  );
  const sig = crypto.sign("sha256", tbs, privateKey);
  const certDer = seq(tbs, algSha256Rsa, bitStr(sig));
  return {
    certificatePem: toPem("CERTIFICATE", certDer),
    privateKeyPem: String(privateKey.export({ type: "pkcs8", format: "pem" })),
  };
}
