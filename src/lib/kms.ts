/** Key Management Service: shapes and checks shared by the console pages and the server routes. */

export type KeyUsage = "ENCRYPT_DECRYPT" | "SIGN_VERIFY" | "GENERATE_VERIFY_MAC" | "KEY_AGREEMENT" | "ENCAPSULATE_DECAPSULATE";
export type KeyOrigin = "AWS_KMS" | "EXTERNAL";
export type KeyManager = "CUSTOMER" | "AWS";

export interface Tag {
  key: string;
  value: string;
}

export interface KeySummary {
  id: string;
  arn: string;
  aliases: string[];
  description: string;
  state: string;
  keySpec: string;
  keyUsage: KeyUsage;
  origin: string;
  manager: KeyManager;
  multiRegion: boolean;
  /** PRIMARY or REPLICA, for multi-Region keys. */
  multiRegionType?: string;
  createdAt?: string;
  tags: Tag[];
}

export interface KeyRotation {
  materialId?: string;
  state?: string;
  date?: string;
  type?: string;
}

export interface KeyDetails extends KeySummary {
  account: string;
  policy: string;
  encryptionAlgorithms: string[];
  signingAlgorithms: string[];
  macAlgorithms: string[];
  keyAgreementAlgorithms: string[];
  deletionDate?: string;
  pendingWindowDays?: number;
  validTo?: string;
  expirationModel?: string;
  currentMaterialId?: string;
  primary?: { arn: string; region: string };
  replicas: { arn: string; region: string }[];
  /** Null when the key can't rotate automatically (asymmetric, HMAC, imported). */
  rotation: { enabled: boolean; periodDays?: number; nextRotation?: string; onDemandStarted?: string } | null;
  rotations: KeyRotation[];
  /** PEM, for asymmetric keys. */
  publicKey?: string;
}

// ---------- Key types ----------

export const USAGE_LABELS: Record<KeyUsage, string> = {
  ENCRYPT_DECRYPT: "Encrypt and decrypt",
  SIGN_VERIFY: "Sign and verify",
  GENERATE_VERIFY_MAC: "Generate and verify MAC",
  KEY_AGREEMENT: "Key agreement",
  ENCAPSULATE_DECAPSULATE: "Encapsulate and decapsulate",
};

export const isHmac = (spec: string) => spec.startsWith("HMAC_");
export const isSymmetric = (spec: string) => spec === "SYMMETRIC_DEFAULT" || isHmac(spec);
export const keyTypeLabel = (spec: string) => (isSymmetric(spec) ? "Symmetric" : "Asymmetric");
export const usageLabel = (u: string) => USAGE_LABELS[u as KeyUsage] ?? u;
export const regionalityLabel = (k: Pick<KeySummary, "multiRegion">) => (k.multiRegion ? "Multi-Region" : "Single-Region");
/** Only symmetric encryption keys made by KMS rotate automatically. */
export const canRotate = (k: Pick<KeySummary, "keySpec" | "origin">) => k.keySpec === "SYMMETRIC_DEFAULT" && k.origin === "AWS_KMS";

export type KeyType = "symmetric" | "asymmetric";

export const USAGES: Record<KeyType, KeyUsage[]> = {
  symmetric: ["ENCRYPT_DECRYPT", "GENERATE_VERIFY_MAC"],
  asymmetric: ["ENCRYPT_DECRYPT", "SIGN_VERIFY", "KEY_AGREEMENT", "ENCAPSULATE_DECAPSULATE"],
};

export const USAGE_DESCRIPTIONS: Record<KeyType, Partial<Record<KeyUsage, string>>> = {
  symmetric: {
    ENCRYPT_DECRYPT: "Encrypt and decrypt data, and generate data keys. This is the key type AWS services use.",
    GENERATE_VERIFY_MAC: "Generate and verify hash-based message authentication codes (HMAC).",
  },
  asymmetric: {
    ENCRYPT_DECRYPT: "Encrypt with the public key, and decrypt with the private key.",
    SIGN_VERIFY: "Sign messages with the private key, and verify signatures with the public key.",
    KEY_AGREEMENT: "Derive shared secrets (ECDH).",
    ENCAPSULATE_DECAPSULATE: "Encapsulate and decapsulate shared secrets (ML-KEM).",
  },
};

/** The key specs the console offers for each key type and usage, first one preselected. */
export function keySpecsFor(type: KeyType, usage: KeyUsage): string[] {
  if (type === "symmetric") return usage === "GENERATE_VERIFY_MAC" ? ["HMAC_224", "HMAC_256", "HMAC_384", "HMAC_512"] : ["SYMMETRIC_DEFAULT"];
  switch (usage) {
    case "ENCRYPT_DECRYPT":
      return ["RSA_2048", "RSA_3072", "RSA_4096"];
    case "SIGN_VERIFY":
      return ["RSA_2048", "RSA_3072", "RSA_4096", "ECC_NIST_P256", "ECC_NIST_P384", "ECC_NIST_P521", "ECC_SECG_P256K1", "ECC_NIST_EDWARDS25519", "ML_DSA_44", "ML_DSA_65", "ML_DSA_87"];
    case "KEY_AGREEMENT":
      return ["ECC_NIST_P256", "ECC_NIST_P384", "ECC_NIST_P521"];
    case "ENCAPSULATE_DECAPSULATE":
      return ["ML_KEM_512", "ML_KEM_768", "ML_KEM_1024"];
    default:
      return [];
  }
}

export const SPEC_DESCRIPTIONS: Record<string, string> = {
  SYMMETRIC_DEFAULT: "A 256-bit AES-GCM key.",
  HMAC_224: "HMAC with SHA-224.",
  HMAC_256: "HMAC with SHA-256.",
  HMAC_384: "HMAC with SHA-384.",
  HMAC_512: "HMAC with SHA-512.",
  RSA_2048: "RSA key pair, 2048-bit modulus.",
  RSA_3072: "RSA key pair, 3072-bit modulus.",
  RSA_4096: "RSA key pair, 4096-bit modulus.",
  ECC_NIST_P256: "Elliptic curve key pair on NIST P-256 (secp256r1).",
  ECC_NIST_P384: "Elliptic curve key pair on NIST P-384 (secp384r1).",
  ECC_NIST_P521: "Elliptic curve key pair on NIST P-521 (secp521r1).",
  ECC_SECG_P256K1: "Elliptic curve key pair on secp256k1, used for cryptocurrencies.",
  ECC_NIST_EDWARDS25519: "EdDSA key pair on Edwards25519 (Ed25519).",
  ML_DSA_44: "Post-quantum ML-DSA signing key pair, security category 2.",
  ML_DSA_65: "Post-quantum ML-DSA signing key pair, security category 3.",
  ML_DSA_87: "Post-quantum ML-DSA signing key pair, security category 5.",
  ML_KEM_512: "Post-quantum ML-KEM key pair, security category 1.",
  ML_KEM_768: "Post-quantum ML-KEM key pair, security category 3.",
  ML_KEM_1024: "Post-quantum ML-KEM key pair, security category 5.",
};

/** Status indicator type and label for a key state. */
export function stateStatus(state: string): { type: "success" | "stopped" | "pending" | "in-progress" | "error"; label: string } {
  switch (state) {
    case "Enabled":
      return { type: "success", label: "Enabled" };
    case "Disabled":
      return { type: "stopped", label: "Disabled" };
    case "PendingDeletion":
      return { type: "pending", label: "Pending deletion" };
    case "PendingReplicaDeletion":
      return { type: "pending", label: "Pending replica deletion" };
    case "PendingImport":
      return { type: "pending", label: "Pending import" };
    case "Creating":
      return { type: "in-progress", label: "Creating" };
    case "Updating":
      return { type: "in-progress", label: "Updating" };
    default:
      return { type: "error", label: state || "Unavailable" };
  }
}

export const keyHref = (id: string, tab?: string) => `/kms/key?id=${encodeURIComponent(id)}${tab ? `&tab=${tab}` : ""}`;
export const keyName = (k: Pick<KeySummary, "aliases" | "id">) => (k.aliases[0] ? k.aliases[0].replace(/^alias\//, "") : k.id);

// ---------- Checks ----------

/** The alias, as typed in the console (without "alias/"). */
export function aliasError(alias: string): string | null {
  const name = alias.replace(/^alias\//, "");
  if (!name) return "Enter an alias.";
  if (name.length > 250) return "An alias can have up to 256 characters, including alias/.";
  if (!/^[a-zA-Z0-9/_-]+$/.test(name)) return "An alias can have only letters, numbers, slashes (/), underscores (_) and dashes (-).";
  if (name.startsWith("aws/")) return "Aliases that begin with aws/ are reserved for AWS managed keys.";
  return null;
}

export const aliasName = (alias: string) => `alias/${alias.replace(/^alias\//, "")}`;

export const descriptionError = (d: string) => (d.length > 8192 ? "A description can have up to 8,192 characters." : null);

export function tagsError(tags: Tag[]): string | null {
  if (tags.length > 50) return "A key can have up to 50 tags.";
  const keys = new Set<string>();
  for (const t of tags) {
    if (!t.key) return "Enter a key for each tag.";
    if (t.key.length > 128) return "A tag key can have up to 128 characters.";
    if (t.value.length > 256) return "A tag value can have up to 256 characters.";
    if (t.key.startsWith("aws:")) return "Tag keys can't begin with aws:.";
    if (keys.has(t.key)) return `The tag key ${t.key} is used more than once.`;
    keys.add(t.key);
  }
  return null;
}

export function accountsError(accounts: string[]): string | null {
  for (const a of accounts) if (!/^\d{12}$/.test(a)) return "Enter each AWS account ID as 12 digits.";
  if (new Set(accounts).size !== accounts.length) return "Each AWS account can be added once.";
  return null;
}

export function waitingPeriodError(days: string): string | null {
  const n = Number(days);
  return /^\d+$/.test(days) && n >= 7 && n <= 30 ? null : "Enter a waiting period between 7 and 30 days.";
}

export function rotationPeriodError(days: string): string | null {
  const n = Number(days);
  return /^\d+$/.test(days) && n >= 90 && n <= 2560 ? null : "Enter a rotation period between 90 and 2560 days.";
}

export function policyError(policy: string): string | null {
  if (!policy.trim()) return "Enter a key policy.";
  if (new TextEncoder().encode(policy).length > 32768) return "A key policy can be up to 32 KB.";
  try {
    const p = JSON.parse(policy);
    if (!p || typeof p !== "object" || Array.isArray(p)) return "The key policy must be a JSON object.";
    if (!p.Statement) return "The key policy needs a Statement.";
  } catch (e) {
    return `The key policy isn't valid JSON: ${(e as Error).message}`;
  }
  return null;
}

// ---------- Key policy (as the console writes it) ----------

const ROOT_SID = "Enable IAM User Permissions";
const ADMIN_SID = "Allow access for Key Administrators";
const USE_SID = "Allow use of the key";
const GRANT_SID = "Allow attachment of persistent resources";

const ADMIN_ACTIONS = [
  "kms:Create*",
  "kms:Describe*",
  "kms:Enable*",
  "kms:List*",
  "kms:Put*",
  "kms:Update*",
  "kms:Revoke*",
  "kms:Disable*",
  "kms:Get*",
  "kms:Delete*",
  "kms:TagResource",
  "kms:UntagResource",
  "kms:ScheduleKeyDeletion",
  "kms:CancelKeyDeletion",
  "kms:RotateKeyOnDemand",
];
const DELETE_ACTIONS = ["kms:ScheduleKeyDeletion", "kms:CancelKeyDeletion"];

function keyUserActions(usage: KeyUsage, spec: string): string[] {
  if (usage === "GENERATE_VERIFY_MAC") return ["kms:DescribeKey", "kms:GenerateMac", "kms:VerifyMac"];
  if (usage === "SIGN_VERIFY") return ["kms:DescribeKey", "kms:GetPublicKey", "kms:Sign", "kms:Verify"];
  if (usage === "KEY_AGREEMENT") return ["kms:DescribeKey", "kms:GetPublicKey", "kms:DeriveSharedSecret"];
  if (usage === "ENCAPSULATE_DECAPSULATE") return ["kms:DescribeKey", "kms:GetPublicKey", "kms:Encapsulate", "kms:Decapsulate"];
  if (spec === "SYMMETRIC_DEFAULT") return ["kms:Encrypt", "kms:Decrypt", "kms:ReEncrypt*", "kms:GenerateDataKey*", "kms:DescribeKey"];
  return ["kms:Encrypt", "kms:Decrypt", "kms:ReEncrypt*", "kms:DescribeKey", "kms:GetPublicKey"];
}

export interface PolicyPermissions {
  /** IAM user and role ARNs. */
  admins: string[];
  allowAdminsDelete: boolean;
  users: string[];
  /** Other AWS account IDs. */
  accounts: string[];
}

export interface PolicyKey {
  account: string;
  usage: KeyUsage;
  spec: string;
  origin: string;
  multiRegion: boolean;
}

export const accountRoot = (account: string) => `arn:aws:iam::${account}:root`;

/** The key policy the console writes from the chosen key administrators, key users and other accounts. */
export function buildKeyPolicy(key: PolicyKey, p: PolicyPermissions): string {
  const statements: object[] = [{ Sid: ROOT_SID, Effect: "Allow", Principal: { AWS: accountRoot(key.account) }, Action: "kms:*", Resource: "*" }];
  if (p.admins.length) {
    let actions = [...ADMIN_ACTIONS];
    if (!p.allowAdminsDelete) actions = actions.filter((a) => !DELETE_ACTIONS.includes(a));
    if (key.origin === "EXTERNAL") actions.push("kms:ImportKeyMaterial");
    if (key.multiRegion) actions.push("kms:ReplicateKey", "kms:UpdatePrimaryRegion");
    statements.push({ Sid: ADMIN_SID, Effect: "Allow", Principal: { AWS: p.admins }, Action: actions, Resource: "*" });
  }
  const users = [...p.users, ...p.accounts.map(accountRoot)];
  if (users.length) {
    statements.push({ Sid: USE_SID, Effect: "Allow", Principal: { AWS: users }, Action: keyUserActions(key.usage, key.spec), Resource: "*" });
    statements.push({
      Sid: GRANT_SID,
      Effect: "Allow",
      Principal: { AWS: users },
      Action: ["kms:CreateGrant", "kms:ListGrants", "kms:RevokeGrant"],
      Resource: "*",
      Condition: { Bool: { "kms:GrantIsForAWSResource": "true" } },
    });
  }
  return JSON.stringify({ Version: "2012-10-17", Id: "key-consolepolicy-3", Statement: statements }, null, 2);
}

const list = (v: unknown): string[] => (typeof v === "string" ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/**
 * Reads the key administrators, key users and other accounts from a key policy, for the
 * console's default view. Null when the policy isn't one the default view can show: it has
 * statements other than the console's own, or they were changed.
 */
export function parseKeyPolicy(policy: string, account: string): PolicyPermissions | null {
  let doc: { Statement?: unknown };
  try {
    doc = JSON.parse(policy);
  } catch {
    return null;
  }
  const statements = Array.isArray(doc.Statement) ? doc.Statement : doc.Statement ? [doc.Statement] : [];
  const out: PolicyPermissions = { admins: [], allowAdminsDelete: true, users: [], accounts: [] };
  let root = false;
  let use: string[] | null = null;
  let grant: string[] | null = null;
  for (const s of statements as Record<string, unknown>[]) {
    if (s.Effect !== "Allow" || (s.Condition && s.Sid !== GRANT_SID)) return null;
    const principals = list((s.Principal as { AWS?: unknown } | undefined)?.AWS);
    if (s.Sid === ROOT_SID) {
      if (principals.length !== 1 || principals[0] !== accountRoot(account)) return null;
      root = true;
    } else if (s.Sid === ADMIN_SID) {
      out.admins = principals;
      out.allowAdminsDelete = DELETE_ACTIONS.every((a) => list(s.Action).includes(a));
    } else if (s.Sid === USE_SID) use = principals;
    else if (s.Sid === GRANT_SID) grant = principals;
    else return null;
  }
  if (!root) return null;
  const users = use ?? grant ?? [];
  if (grant && [...grant].sort().join() !== [...users].sort().join()) return null;
  for (const p of users) {
    const m = /^arn:aws:iam::(\d{12}):root$/.exec(p);
    if (m) out.accounts.push(m[1]);
    else out.users.push(p);
  }
  return out;
}

// ---------- Create key ----------

export interface CreateKeyForm {
  type: KeyType;
  usage: KeyUsage;
  spec: string;
  origin: KeyOrigin;
  understandImport: boolean;
  multiRegion: boolean;
  alias: string;
  description: string;
  tags: Tag[];
  admins: string[];
  allowAdminsDelete: boolean;
  users: string[];
  accounts: string[];
  /** The key policy as edited on the Review step; null while it follows the permissions chosen. */
  policy: string | null;
}

export const defaultKeyForm = (): CreateKeyForm => ({
  type: "symmetric",
  usage: "ENCRYPT_DECRYPT",
  spec: "SYMMETRIC_DEFAULT",
  origin: "AWS_KMS",
  understandImport: false,
  multiRegion: false,
  alias: "",
  description: "",
  tags: [],
  admins: [],
  allowAdminsDelete: true,
  users: [],
  accounts: [],
  policy: null,
});

export const keyPolicyOf = (f: CreateKeyForm, account: string) =>
  f.policy ?? buildKeyPolicy({ account, usage: f.usage, spec: f.spec, origin: f.origin, multiRegion: f.multiRegion }, f);

/** What's wrong on one step of Create key: 0 configure, 1 labels, 2 administrators, 3 usage, 4 review. */
export function createStepError(f: CreateKeyForm, step: number): string | null {
  if (step === 0) {
    if (!USAGES[f.type].includes(f.usage)) return "Choose a key usage.";
    if (!keySpecsFor(f.type, f.usage).includes(f.spec)) return "Choose a key spec.";
    if (f.origin === "EXTERNAL" && !f.understandImport) return "Confirm that you understand the implications of using an imported key.";
  }
  if (step === 1) return aliasError(f.alias) ?? descriptionError(f.description) ?? tagsError(f.tags);
  if (step === 3) return accountsError(f.accounts);
  if (step === 4 && f.policy !== null) return policyError(f.policy);
  return null;
}

export const createKeyError = (f: CreateKeyForm) => [0, 1, 2, 3, 4].map((s) => createStepError(f, s)).find(Boolean) ?? null;

// ---------- Import key material ----------

export const WRAPPING_SPECS = ["RSA_4096", "RSA_3072", "RSA_2048"] as const;
export const WRAPPING_ALGORITHMS = ["RSA_AES_KEY_WRAP_SHA_256", "RSA_AES_KEY_WRAP_SHA_1", "RSAES_OAEP_SHA_256", "RSAES_OAEP_SHA_1"] as const;

export interface ImportForm {
  material: string;
  token: string;
  expires: boolean;
  /** YYYY-MM-DD, in UTC. */
  validTo: string;
}

export function importError(f: ImportForm, now: Date): string | null {
  if (!f.material) return "Choose the wrapped key material.";
  if (!f.token) return "Choose the import token.";
  if (f.expires) {
    const d = new Date(`${f.validTo}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.validTo) || isNaN(d.getTime())) return "Enter an expiration date.";
    if (d.getTime() <= now.getTime()) return "The expiration date must be in the future.";
    if (d.getTime() > now.getTime() + 365 * 86400_000) return "The expiration date can be up to 365 days from now.";
  }
  return null;
}

/** A public key (DER, base64) as PEM. */
export function toPem(base64: string): string {
  const lines = base64.match(/.{1,64}/g) ?? [];
  return `-----BEGIN PUBLIC KEY-----\n${lines.join("\n")}\n-----END PUBLIC KEY-----\n`;
}

export const ON_DEMAND_LIMIT = 25;
export const onDemandUsed = (rotations: KeyRotation[]) => rotations.filter((r) => r.type === "ON_DEMAND").length;
