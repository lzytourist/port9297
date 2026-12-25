import "server-only";
import {
  CancelKeyDeletionCommand,
  CreateAliasCommand,
  CreateKeyCommand,
  DeleteAliasCommand,
  DeleteImportedKeyMaterialCommand,
  DescribeKeyCommand,
  DisableKeyCommand,
  DisableKeyRotationCommand,
  EnableKeyCommand,
  EnableKeyRotationCommand,
  GetKeyPolicyCommand,
  GetKeyRotationStatusCommand,
  GetParametersForImportCommand,
  GetPublicKeyCommand,
  ImportKeyMaterialCommand,
  ListAliasesCommand,
  ListKeyRotationsCommand,
  ListKeysCommand,
  ListResourceTagsCommand,
  PutKeyPolicyCommand,
  ReplicateKeyCommand,
  RotateKeyOnDemandCommand,
  ScheduleKeyDeletionCommand,
  TagResourceCommand,
  UntagResourceCommand,
  UpdateKeyDescriptionCommand,
  UpdatePrimaryRegionCommand,
  type AliasListEntry,
  type KeyMetadata,
  type KMSClient,
} from "@aws-sdk/client-kms";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { Target } from "@/server/services/s3";
import { aliasName, canRotate, isSymmetric, toPem, type CreateKeyForm, type ImportForm, type KeyDetails, type KeyManager, type KeySummary, type KeyUsage, type Tag } from "@/lib/kms";

const kms = (t: Target, region = t.region): Promise<KMSClient> => getClient("kms", t.port, region);
const iso = (d?: Date) => d?.toISOString();
const b64 = (u?: Uint8Array) => (u ? Buffer.from(u).toString("base64") : "");

async function allAliases(client: KMSClient, keyId?: string): Promise<AliasListEntry[]> {
  const out: AliasListEntry[] = [];
  let Marker: string | undefined;
  do {
    const r = await client.send(new ListAliasesCommand({ KeyId: keyId, Marker }));
    out.push(...(r.Aliases ?? []));
    Marker = r.Truncated ? r.NextMarker : undefined;
  } while (Marker);
  return out;
}

async function tagsOf(client: KMSClient, keyId: string): Promise<Tag[]> {
  const r = await client.send(new ListResourceTagsCommand({ KeyId: keyId })).catch(() => null);
  return (r?.Tags ?? []).map((x) => ({ key: x.TagKey!, value: x.TagValue ?? "" }));
}

function summary(m: KeyMetadata, aliases: AliasListEntry[], tags: Tag[]): KeySummary {
  return {
    id: m.KeyId!,
    arn: m.Arn!,
    aliases: aliases.filter((a) => a.TargetKeyId === m.KeyId).map((a) => a.AliasName!).sort(),
    description: m.Description ?? "",
    state: m.KeyState ?? "",
    keySpec: m.KeySpec ?? "SYMMETRIC_DEFAULT",
    keyUsage: (m.KeyUsage ?? "ENCRYPT_DECRYPT") as KeyUsage,
    origin: m.Origin ?? "AWS_KMS",
    manager: (m.KeyManager ?? "CUSTOMER") as KeyManager,
    multiRegion: m.MultiRegion === true,
    multiRegionType: m.MultiRegionConfiguration?.MultiRegionKeyType,
    createdAt: iso(m.CreationDate),
    tags,
  };
}

/** The keys in the Region that `manager` manages: your customer managed keys, or the AWS managed keys services made. */
export async function listKeys(t: Target, manager: KeyManager): Promise<KeySummary[]> {
  const client = await kms(t);
  const ids: string[] = [];
  let Marker: string | undefined;
  do {
    const r = await client.send(new ListKeysCommand({ Marker }));
    ids.push(...(r.Keys ?? []).map((k) => k.KeyId!));
    Marker = r.Truncated ? r.NextMarker : undefined;
  } while (Marker);
  const [aliases, described] = await Promise.all([allAliases(client), Promise.all(ids.map((KeyId) => client.send(new DescribeKeyCommand({ KeyId }))))]);
  const keys = described.map((d) => d.KeyMetadata!).filter((m) => m.KeyManager === manager);
  return Promise.all(keys.map(async (m) => summary(m, aliases, manager === "CUSTOMER" ? await tagsOf(client, m.KeyId!) : [])));
}

/** Everything the key's page shows: configuration, policy, rotation, public key and tags. */
export async function getKey(t: Target, id: string): Promise<KeyDetails> {
  const client = await kms(t);
  const m = (await client.send(new DescribeKeyCommand({ KeyId: id }))).KeyMetadata!;
  const keyId = m.KeyId!;
  const customer = m.KeyManager === "CUSTOMER";
  const [aliases, policy, rotation, rotations, tags, publicKey] = await Promise.all([
    allAliases(client, keyId),
    client.send(new GetKeyPolicyCommand({ KeyId: keyId, PolicyName: "default" })).then((r) => r.Policy ?? "").catch(() => ""),
    canRotate(summary(m, [], [])) ? client.send(new GetKeyRotationStatusCommand({ KeyId: keyId })).catch(() => null) : Promise.resolve(null),
    m.KeySpec === "SYMMETRIC_DEFAULT" ? client.send(new ListKeyRotationsCommand({ KeyId: keyId })).then((r) => r.Rotations ?? []).catch(() => []) : Promise.resolve([]),
    customer ? tagsOf(client, keyId) : Promise.resolve([]),
    !isSymmetric(m.KeySpec ?? "SYMMETRIC_DEFAULT") && m.KeyState !== "PendingImport"
      ? client.send(new GetPublicKeyCommand({ KeyId: keyId })).then((r) => toPem(b64(r.PublicKey))).catch(() => undefined)
      : Promise.resolve(undefined),
  ]);
  const mr = m.MultiRegionConfiguration;
  return {
    ...summary(m, aliases, tags),
    account: m.AWSAccountId!,
    policy,
    encryptionAlgorithms: m.EncryptionAlgorithms ?? [],
    signingAlgorithms: m.SigningAlgorithms ?? [],
    macAlgorithms: m.MacAlgorithms ?? [],
    keyAgreementAlgorithms: m.KeyAgreementAlgorithms ?? [],
    deletionDate: iso(m.DeletionDate),
    pendingWindowDays: m.PendingDeletionWindowInDays,
    validTo: iso(m.ValidTo),
    expirationModel: m.ExpirationModel,
    currentMaterialId: m.CurrentKeyMaterialId,
    primary: mr?.PrimaryKey ? { arn: mr.PrimaryKey.Arn!, region: mr.PrimaryKey.Region! } : undefined,
    replicas: (mr?.ReplicaKeys ?? []).map((r) => ({ arn: r.Arn!, region: r.Region! })),
    rotation: rotation
      ? { enabled: rotation.KeyRotationEnabled === true, periodDays: rotation.RotationPeriodInDays, nextRotation: iso(rotation.NextRotationDate), onDemandStarted: iso(rotation.OnDemandRotationStartDate) }
      : null,
    rotations: rotations.map((r) => ({ materialId: r.KeyMaterialId, state: r.KeyMaterialState, date: iso(r.RotationDate), type: r.RotationType })),
    publicKey,
  };
}

async function assertAliasFree(client: KMSClient, alias: string) {
  const name = aliasName(alias);
  if ((await allAliases(client)).some((a) => a.AliasName === name)) throw new HttpError(400, "AlreadyExistsException", `The alias ${name} already exists in this Region.`);
}

/** Create key: the key with its policy, description and tags, then its alias. */
export async function createKey(t: Target, f: CreateKeyForm, policy: string) {
  const client = await kms(t);
  await assertAliasFree(client, f.alias);
  const r = await client.send(
    new CreateKeyCommand({
      KeyUsage: f.usage,
      KeySpec: f.spec as never,
      Origin: f.origin,
      MultiRegion: f.multiRegion,
      Description: f.description || undefined,
      Policy: policy,
      Tags: f.tags.length ? f.tags.map((x) => ({ TagKey: x.key, TagValue: x.value })) : undefined,
    }),
  );
  const keyId = r.KeyMetadata!.KeyId!;
  await client.send(new CreateAliasCommand({ AliasName: aliasName(f.alias), TargetKeyId: keyId }));
  return { keyId, state: r.KeyMetadata!.KeyState };
}

export async function setEnabled(t: Target, id: string, enabled: boolean) {
  await (await kms(t)).send(enabled ? new EnableKeyCommand({ KeyId: id }) : new DisableKeyCommand({ KeyId: id }));
}

export async function scheduleDeletion(t: Target, id: string, days: number) {
  const r = await (await kms(t)).send(new ScheduleKeyDeletionCommand({ KeyId: id, PendingWindowInDays: days }));
  return { deletionDate: iso(r.DeletionDate) };
}

export async function cancelDeletion(t: Target, id: string) {
  await (await kms(t)).send(new CancelKeyDeletionCommand({ KeyId: id }));
}

export async function updateDescription(t: Target, id: string, description: string) {
  await (await kms(t)).send(new UpdateKeyDescriptionCommand({ KeyId: id, Description: description }));
}

export async function putPolicy(t: Target, id: string, policy: string) {
  await (await kms(t)).send(new PutKeyPolicyCommand({ KeyId: id, PolicyName: "default", Policy: policy }));
}

/** Automatic key rotation: on with a rotation period, or off. */
export async function setRotation(t: Target, id: string, enabled: boolean, periodDays: number) {
  const client = await kms(t);
  await client.send(enabled ? new EnableKeyRotationCommand({ KeyId: id, RotationPeriodInDays: periodDays }) : new DisableKeyRotationCommand({ KeyId: id }));
}

export async function rotateNow(t: Target, id: string) {
  await (await kms(t)).send(new RotateKeyOnDemandCommand({ KeyId: id }));
}

export async function createAlias(t: Target, id: string, alias: string) {
  const client = await kms(t);
  await assertAliasFree(client, alias);
  await client.send(new CreateAliasCommand({ AliasName: aliasName(alias), TargetKeyId: id }));
}

export async function deleteAlias(t: Target, alias: string) {
  await (await kms(t)).send(new DeleteAliasCommand({ AliasName: aliasName(alias) }));
}

export async function setTags(t: Target, id: string, tags: Tag[]) {
  const client = await kms(t);
  const current = await tagsOf(client, id);
  const keys = new Set(tags.map((x) => x.key));
  const removed = current.filter((x) => !keys.has(x.key)).map((x) => x.key);
  if (removed.length) await client.send(new UntagResourceCommand({ KeyId: id, TagKeys: removed }));
  const changed = tags.filter((x) => current.find((c) => c.key === x.key)?.value !== x.value);
  if (changed.length) await client.send(new TagResourceCommand({ KeyId: id, Tags: changed.map((x) => ({ TagKey: x.key, TagValue: x.value })) }));
}

/** Download wrapping public key and import token: both valid for 24 hours. */
export async function importParameters(t: Target, id: string, spec: string, algorithm: string) {
  const r = await (await kms(t)).send(new GetParametersForImportCommand({ KeyId: id, WrappingKeySpec: spec as never, WrappingAlgorithm: algorithm as never }));
  return { publicKey: b64(r.PublicKey), importToken: b64(r.ImportToken), validTo: iso(r.ParametersValidTo) };
}

export async function importMaterial(t: Target, id: string, f: ImportForm) {
  await (await kms(t)).send(
    new ImportKeyMaterialCommand({
      KeyId: id,
      EncryptedKeyMaterial: Buffer.from(f.material, "base64"),
      ImportToken: Buffer.from(f.token, "base64"),
      ExpirationModel: f.expires ? "KEY_MATERIAL_EXPIRES" : "KEY_MATERIAL_DOES_NOT_EXPIRE",
      ValidTo: f.expires ? new Date(`${f.validTo}T00:00:00Z`) : undefined,
    }),
  );
}

export async function deleteMaterial(t: Target, id: string) {
  await (await kms(t)).send(new DeleteImportedKeyMaterialCommand({ KeyId: id }));
}

/** Create new replica keys: one per Region, each with the alias in its own Region. */
export async function replicateKey(t: Target, id: string, input: { regions: string[]; alias: string; description: string; tags: Tag[]; policy: string }) {
  const client = await kms(t);
  for (const region of input.regions) await assertAliasFree(await kms(t, region), input.alias);
  for (const region of input.regions) {
    const r = await client.send(
      new ReplicateKeyCommand({
        KeyId: id,
        ReplicaRegion: region,
        Description: input.description || undefined,
        Policy: input.policy,
        Tags: input.tags.length ? input.tags.map((x) => ({ TagKey: x.key, TagValue: x.value })) : undefined,
      }),
    );
    await (await kms(t, region)).send(new CreateAliasCommand({ AliasName: aliasName(input.alias), TargetKeyId: r.ReplicaKeyMetadata!.KeyId! }));
  }
}

export async function updatePrimaryRegion(t: Target, id: string, region: string) {
  await (await kms(t)).send(new UpdatePrimaryRegionCommand({ KeyId: id, PrimaryRegion: region }));
}

/** How many customer managed keys the Region has, for the home page. */
export async function countCustomerKeys(t: Target) {
  return (await listKeys(t, "CUSTOMER")).length;
}
