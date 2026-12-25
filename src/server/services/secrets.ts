import "server-only";
import { AddPermissionCommand } from "@aws-sdk/client-lambda";
import {
  CancelRotateSecretCommand,
  CreateSecretCommand,
  DeleteResourcePolicyCommand,
  DeleteSecretCommand,
  DescribeSecretCommand,
  GetResourcePolicyCommand,
  GetSecretValueCommand,
  ListSecretsCommand,
  ListSecretVersionIdsCommand,
  PutResourcePolicyCommand,
  PutSecretValueCommand,
  RemoveRegionsFromReplicationCommand,
  ReplicateSecretToRegionsCommand,
  RestoreSecretCommand,
  RotateSecretCommand,
  StopReplicationToReplicaCommand,
  TagResourceCommand,
  UntagResourceCommand,
  UpdateSecretCommand,
  type SecretListEntry,
  type SecretsManagerClient,
} from "@aws-sdk/client-secrets-manager";
import { getClient } from "@/server/aws/clients";
import type { Target } from "@/server/services/s3";
import { rotationSchedule, type CreateSecretForm, type ReplicaInput, type RotationForm, type SecretDetails, type SecretSummary, type SecretValue } from "@/lib/secrets";

const sm = (t: Target): Promise<SecretsManagerClient> => getClient("secretsmanager", t.port, t.region);
const iso = (d?: Date) => d?.toISOString();

function summary(s: SecretListEntry): SecretSummary {
  return {
    name: s.Name!,
    arn: s.ARN!,
    description: s.Description ?? "",
    lastRetrieved: iso(s.LastAccessedDate),
    lastChanged: iso(s.LastChangedDate),
    createdAt: iso(s.CreatedDate),
    deletedDate: iso(s.DeletedDate),
    primaryRegion: s.PrimaryRegion,
    tags: (s.Tags ?? []).map((x) => ({ key: x.Key!, value: x.Value ?? "" })),
  };
}

export async function listSecrets(t: Target, includeDeleted: boolean): Promise<SecretSummary[]> {
  const client = await sm(t);
  const out: SecretSummary[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(new ListSecretsCommand({ IncludePlannedDeletion: includeDeleted, MaxResults: 100, NextToken: token }));
    out.push(...(page.SecretList ?? []).map(summary));
    token = page.NextToken;
  } while (token);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getSecret(t: Target, name: string): Promise<SecretDetails> {
  const client = await sm(t);
  const d = await client.send(new DescribeSecretCommand({ SecretId: name }));
  const [versions, policy] = await Promise.all([
    client.send(new ListSecretVersionIdsCommand({ SecretId: name, IncludeDeprecated: false })).catch(() => null),
    client.send(new GetResourcePolicyCommand({ SecretId: name })).catch(() => null),
  ]);
  const dated = new Map((versions?.Versions ?? []).map((v) => [v.VersionId!, v]));
  return {
    ...summary({ ...d, LastAccessedDate: d.LastAccessedDate } as SecretListEntry),
    kmsKeyId: d.KmsKeyId,
    rotationEnabled: d.RotationEnabled === true,
    rotationLambdaArn: d.RotationLambdaARN,
    rotationRules: d.RotationRules ? { ScheduleExpression: d.RotationRules.ScheduleExpression, Duration: d.RotationRules.Duration, AutomaticallyAfterDays: d.RotationRules.AutomaticallyAfterDays } : undefined,
    lastRotated: iso(d.LastRotatedDate),
    nextRotation: iso(d.NextRotationDate),
    owningService: d.OwningService,
    versions: Object.entries(d.VersionIdsToStages ?? {})
      .map(([id, stages]) => ({ id, stages, createdAt: iso(dated.get(id)?.CreatedDate), lastAccessed: iso(dated.get(id)?.LastAccessedDate) }))
      .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "")),
    replicas: (d.ReplicationStatus ?? []).map((r) => ({ region: r.Region!, kmsKeyId: r.KmsKeyId, status: r.Status ?? "-", message: r.StatusMessage, lastAccessed: iso(r.LastAccessedDate) })),
    policy: policy?.ResourcePolicy,
  };
}

export async function getSecretValue(t: Target, name: string, versionId?: string): Promise<SecretValue> {
  const r = await (await sm(t)).send(new GetSecretValueCommand({ SecretId: name, VersionId: versionId }));
  return { versionId: r.VersionId!, stages: r.VersionStages ?? [], string: r.SecretString, binary: r.SecretBinary ? Buffer.from(r.SecretBinary).toString("base64") : undefined };
}

export async function putSecretValue(t: Target, name: string, value: string) {
  const r = await (await sm(t)).send(new PutSecretValueCommand({ SecretId: name, SecretString: value }));
  return { versionId: r.VersionId };
}

/** Lets Secrets Manager invoke the rotation function: without it, RotateSecret is refused. */
async function allowRotation(t: Target, functionArn: string) {
  const lambda = await getClient("lambda", t.port, t.region);
  await lambda
    .send(new AddPermissionCommand({ FunctionName: functionArn, StatementId: "SecretsManagerAccess", Action: "lambda:InvokeFunction", Principal: "secretsmanager.amazonaws.com" }))
    .catch((e: { name?: string }) => {
      if (e.name !== "ResourceConflictException") throw e;
    });
}

/** Edit rotation: turns automatic rotation on (with its schedule and function) or off. */
export async function setRotation(t: Target, name: string, r: RotationForm) {
  const client = await sm(t);
  if (!r.enabled) {
    await client.send(new CancelRotateSecretCommand({ SecretId: name }));
    return;
  }
  await allowRotation(t, r.functionArn);
  await client.send(
    new RotateSecretCommand({
      SecretId: name,
      RotationLambdaARN: r.functionArn,
      RotationRules: { ScheduleExpression: rotationSchedule(r), Duration: r.window.trim() || undefined },
      RotateImmediately: r.rotateImmediately,
    }),
  );
}

export async function rotateNow(t: Target, name: string) {
  const r = await (await sm(t)).send(new RotateSecretCommand({ SecretId: name, RotateImmediately: true }));
  return { versionId: r.VersionId };
}

/** Store a new secret: creates it (with tags and replicas), then sets its resource policy and rotation. */
export async function createSecret(t: Target, f: CreateSecretForm, secretString: string) {
  const client = await sm(t);
  const r = await client.send(
    new CreateSecretCommand({
      Name: f.name,
      Description: f.description || undefined,
      KmsKeyId: f.kmsKeyId === "alias/aws/secretsmanager" ? undefined : f.kmsKeyId,
      SecretString: secretString,
      Tags: f.tags.length ? f.tags.map((x) => ({ Key: x.key, Value: x.value })) : undefined,
      AddReplicaRegions: f.replicas.length ? f.replicas.map((x) => ({ Region: x.region, KmsKeyId: x.kmsKeyId || undefined })) : undefined,
    }),
  );
  if (f.policy.trim()) await client.send(new PutResourcePolicyCommand({ SecretId: f.name, ResourcePolicy: f.policy, BlockPublicPolicy: true }));
  if (f.rotation.enabled) await setRotation(t, f.name, f.rotation);
  return { arn: r.ARN };
}

export async function updateSecret(t: Target, name: string, input: { description?: string; kmsKeyId?: string }) {
  await (await sm(t)).send(new UpdateSecretCommand({ SecretId: name, Description: input.description, KmsKeyId: input.kmsKeyId }));
}

export async function scheduleDeletion(t: Target, name: string, days: number) {
  const r = await (await sm(t)).send(new DeleteSecretCommand({ SecretId: name, RecoveryWindowInDays: days }));
  return { deletionDate: iso(r.DeletionDate) };
}

export async function cancelDeletion(t: Target, name: string) {
  await (await sm(t)).send(new RestoreSecretCommand({ SecretId: name }));
}

/** Edit permissions: saves the policy (refusing ones that make the secret public), or deletes it when empty. */
export async function setPolicy(t: Target, name: string, policy: string) {
  const client = await sm(t);
  if (policy.trim()) await client.send(new PutResourcePolicyCommand({ SecretId: name, ResourcePolicy: policy, BlockPublicPolicy: true }));
  else await client.send(new DeleteResourcePolicyCommand({ SecretId: name }));
}

export async function setTags(t: Target, name: string, tags: { key: string; value: string }[]) {
  const client = await sm(t);
  const current = (await client.send(new DescribeSecretCommand({ SecretId: name }))).Tags ?? [];
  const keys = new Set(tags.map((x) => x.key));
  const removed = current.filter((x) => !keys.has(x.Key!)).map((x) => x.Key!);
  if (removed.length) await client.send(new UntagResourceCommand({ SecretId: name, TagKeys: removed }));
  const changed = tags.filter((x) => current.find((c) => c.Key === x.key)?.Value !== x.value || !current.some((c) => c.Key === x.key));
  if (changed.length) await client.send(new TagResourceCommand({ SecretId: name, Tags: changed.map((x) => ({ Key: x.key, Value: x.value })) }));
}

export async function addReplicas(t: Target, name: string, replicas: ReplicaInput[]) {
  await (await sm(t)).send(new ReplicateSecretToRegionsCommand({ SecretId: name, AddReplicaRegions: replicas.map((x) => ({ Region: x.region, KmsKeyId: x.kmsKeyId || undefined })) }));
}

export async function removeReplica(t: Target, name: string, region: string) {
  await (await sm(t)).send(new RemoveRegionsFromReplicationCommand({ SecretId: name, RemoveReplicaRegions: [region] }));
}

/** Promote to standalone secret: run in the replica's Region. */
export async function promoteReplica(t: Target, name: string) {
  await (await sm(t)).send(new StopReplicationToReplicaCommand({ SecretId: name }));
}
