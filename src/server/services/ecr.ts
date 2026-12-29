import "server-only";
import { createHash } from "node:crypto";
import {
  BatchDeleteImageCommand,
  CompleteLayerUploadCommand,
  CreateRepositoryCommand,
  DeleteLifecyclePolicyCommand,
  DeleteRepositoryCommand,
  DeleteRepositoryPolicyCommand,
  DescribeImagesCommand,
  DescribeRepositoriesCommand,
  GetAuthorizationTokenCommand,
  GetLifecyclePolicyCommand,
  GetRepositoryPolicyCommand,
  InitiateLayerUploadCommand,
  ListTagsForResourceCommand,
  PutImageCommand,
  PutImageScanningConfigurationCommand,
  PutImageTagMutabilityCommand,
  PutLifecyclePolicyCommand,
  SetRepositoryPolicyCommand,
  TagResourceCommand,
  UntagResourceCommand,
  UploadLayerPartCommand,
  type ECRClient,
  type ImageDetail,
  type Repository,
} from "@aws-sdk/client-ecr";
import type {
  EcrImageSummary,
  EcrPushCommands,
  EcrRepositoryDetails,
  EcrRepositorySummary,
  TagPair,
} from "@/lib/containers";
import { getClient } from "@/server/aws/clients";
import { HttpError } from "@/server/http";
import type { Target } from "@/server/services/s3";

const ecr = (t: Target): Promise<ECRClient> => getClient("ecr", t.port, t.region);
const iso = (d?: Date) => d?.toISOString();

function toRepoSummary(r: Repository): EcrRepositorySummary {
  return {
    name: r.repositoryName ?? "",
    arn: r.repositoryArn ?? "",
    uri: r.repositoryUri ?? "",
    registryId: r.registryId ?? "",
    tagMutability: r.imageTagMutability === "IMMUTABLE" ? "IMMUTABLE" : "MUTABLE",
    scanOnPush: Boolean(r.imageScanningConfiguration?.scanOnPush),
    encryptionType: r.encryptionConfiguration?.encryptionType === "KMS" ? "KMS" : "AES256",
    kmsKey: r.encryptionConfiguration?.kmsKey,
    createdAt: iso(r.createdAt),
  };
}

function toImageSummary(d: ImageDetail): EcrImageSummary {
  return {
    digest: d.imageDigest ?? "",
    tags: [...(d.imageTags ?? [])].sort(),
    sizeBytes: d.imageSizeInBytes ?? 0,
    pushedAt: iso(d.imagePushedAt),
    mediaType: d.imageManifestMediaType,
  };
}

async function listAllRepos(client: ECRClient): Promise<Repository[]> {
  const out: Repository[] = [];
  let nextToken: string | undefined;
  do {
    const res = await client.send(new DescribeRepositoriesCommand({ nextToken, maxResults: 100 }));
    out.push(...(res.repositories ?? []));
    nextToken = res.nextToken;
  } while (nextToken);
  return out;
}

async function listAllImages(client: ECRClient, repositoryName: string): Promise<EcrImageSummary[]> {
  const out: EcrImageSummary[] = [];
  let nextToken: string | undefined;
  do {
    const res = await client.send(new DescribeImagesCommand({ repositoryName, nextToken, maxResults: 100 }));
    out.push(...(res.imageDetails ?? []).map(toImageSummary));
    nextToken = res.nextToken;
  } while (nextToken);
  return out.sort((a, b) => (b.pushedAt ?? "").localeCompare(a.pushedAt ?? ""));
}

function buildPushCommands(region: string, repoName: string, uri: string, proxyEndpoint?: string): EcrPushCommands {
  const registryHost = uri.includes("/") ? uri.slice(0, uri.indexOf("/")) : uri;
  const endpointFlag = proxyEndpoint ? ` --endpoint-url ${proxyEndpoint}` : "";
  return {
    login: `aws ecr get-login-password --region ${region}${endpointFlag} | docker login --username AWS --password-stdin ${registryHost}`,
    build: `docker build -t ${repoName} .`,
    tag: `docker tag ${repoName}:latest ${uri}:latest`,
    push: `docker push ${uri}:latest`,
  };
}

export async function countRepositories(t: Target): Promise<number> {
  const client = await ecr(t);
  return (await listAllRepos(client)).length;
}

export async function listRepositories(t: Target): Promise<EcrRepositorySummary[]> {
  const client = await ecr(t);
  const raw = await listAllRepos(client);
  return raw.map(toRepoSummary).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getRepository(t: Target, name: string): Promise<EcrRepositoryDetails> {
  const client = await ecr(t);
  let repo: Repository | undefined;
  try {
    const res = await client.send(new DescribeRepositoriesCommand({ repositoryNames: [name] }));
    repo = res.repositories?.[0];
  } catch (err) {
    if ((err as { name?: string }).name === "RepositoryNotFoundException") {
      throw new HttpError(404, "RepositoryNotFoundException", `ECR repository '${name}' not found.`);
    }
    throw err;
  }
  if (!repo) throw new HttpError(404, "RepositoryNotFoundException", `ECR repository '${name}' not found.`);

  const summary = toRepoSummary(repo);
  const [images, lifecycleRes, policyRes, tagsRes, authRes] = await Promise.all([
    listAllImages(client, name).catch(() => []),
    client.send(new GetLifecyclePolicyCommand({ repositoryName: name })).catch(() => ({ lifecyclePolicyText: undefined })),
    client.send(new GetRepositoryPolicyCommand({ repositoryName: name })).catch(() => ({ policyText: undefined })),
    summary.arn
      ? client.send(new ListTagsForResourceCommand({ resourceArn: summary.arn })).catch(() => ({ tags: [] }))
      : Promise.resolve({ tags: [] }),
    client.send(new GetAuthorizationTokenCommand({})).catch(() => ({ authorizationData: [] })),
  ]);

  const tags: TagPair[] = (tagsRes.tags ?? [])
    .filter((x) => Boolean(x.Key))
    .map((x) => ({ key: x.Key!, value: x.Value ?? "" }))
    .sort((a, b) => a.key.localeCompare(b.key));

  const proxyEndpoint = authRes.authorizationData?.[0]?.proxyEndpoint;

  return {
    ...summary,
    images,
    lifecyclePolicy: lifecycleRes.lifecyclePolicyText?.trim() || null,
    repositoryPolicy: policyRes.policyText?.trim() || null,
    pushCommands: buildPushCommands(t.region, summary.name, summary.uri, proxyEndpoint),
    tags,
  };
}

export async function createRepository(
  t: Target,
  input: {
    name: string;
    tagMutability: "MUTABLE" | "IMMUTABLE";
    scanOnPush: boolean;
    encryptionType: "AES256" | "KMS";
    kmsKey?: string;
    tags: TagPair[];
  },
) {
  const client = await ecr(t);
  const res = await client.send(
    new CreateRepositoryCommand({
      repositoryName: input.name,
      imageTagMutability: input.tagMutability,
      imageScanningConfiguration: { scanOnPush: input.scanOnPush },
      encryptionConfiguration: {
        encryptionType: input.encryptionType,
        ...(input.encryptionType === "KMS" && input.kmsKey ? { kmsKey: input.kmsKey } : {}),
      },
      ...(input.tags.length ? { tags: input.tags.map((x) => ({ Key: x.key, Value: x.value })) } : {}),
    }),
  );
  return {
    name: res.repository?.repositoryName ?? input.name,
    uri: res.repository?.repositoryUri ?? "",
    arn: res.repository?.repositoryArn ?? "",
  };
}

export type UpdateRepositoryInput =
  | { name: string; kind: "mutability"; tagMutability: "MUTABLE" | "IMMUTABLE" }
  | { name: string; kind: "scanning"; scanOnPush: boolean }
  | { name: string; kind: "lifecycle"; policyText: string }
  | { name: string; kind: "policy"; policyText: string }
  | { name: string; kind: "tags"; tags: TagPair[] };

export async function updateRepository(t: Target, input: UpdateRepositoryInput) {
  const client = await ecr(t);

  if (input.kind === "mutability") {
    await client.send(
      new PutImageTagMutabilityCommand({ repositoryName: input.name, imageTagMutability: input.tagMutability }),
    );
    return;
  }

  if (input.kind === "scanning") {
    await client.send(
      new PutImageScanningConfigurationCommand({
        repositoryName: input.name,
        imageScanningConfiguration: { scanOnPush: input.scanOnPush },
      }),
    );
    return;
  }

  if (input.kind === "lifecycle") {
    if (input.policyText.trim()) {
      await client.send(
        new PutLifecyclePolicyCommand({ repositoryName: input.name, lifecyclePolicyText: input.policyText.trim() }),
      );
    } else {
      await client.send(new DeleteLifecyclePolicyCommand({ repositoryName: input.name })).catch((e) => {
        if ((e as { name?: string }).name !== "LifecyclePolicyNotFoundException") throw e;
      });
    }
    return;
  }

  if (input.kind === "policy") {
    if (input.policyText.trim()) {
      await client.send(
        new SetRepositoryPolicyCommand({ repositoryName: input.name, policyText: input.policyText.trim() }),
      );
    } else {
      await client.send(new DeleteRepositoryPolicyCommand({ repositoryName: input.name })).catch((e) => {
        if ((e as { name?: string }).name !== "RepositoryPolicyNotFoundException") throw e;
      });
    }
    return;
  }

  if (input.kind === "tags") {
    const desc = await client.send(new DescribeRepositoriesCommand({ repositoryNames: [input.name] }));
    const arn = desc.repositories?.[0]?.repositoryArn;
    if (!arn) throw new HttpError(404, "RepositoryNotFoundException", `ECR repository '${input.name}' not found.`);
    const current = (await client.send(new ListTagsForResourceCommand({ resourceArn: arn }))).tags ?? [];
    const nextKeys = new Set(input.tags.map((x) => x.key));
    const removed = current.map((x) => x.Key!).filter((k) => Boolean(k) && !nextKeys.has(k));
    if (removed.length) await client.send(new UntagResourceCommand({ resourceArn: arn, tagKeys: removed }));
    if (input.tags.length) {
      await client.send(
        new TagResourceCommand({ resourceArn: arn, tags: input.tags.map((x) => ({ Key: x.key, Value: x.value })) }),
      );
    }
  }
}

async function uploadBlob(client: ECRClient, repositoryName: string, bytes: Uint8Array): Promise<{ digest: string; size: number }> {
  const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  const init = await client.send(new InitiateLayerUploadCommand({ repositoryName }));
  const uploadId = init.uploadId!;
  await client.send(
    new UploadLayerPartCommand({
      repositoryName,
      uploadId,
      partFirstByte: 0,
      partLastByte: bytes.byteLength - 1,
      layerPartBlob: bytes,
    }),
  );
  try {
    await client.send(
      new CompleteLayerUploadCommand({
        repositoryName,
        uploadId,
        layerDigests: [digest],
      }),
    );
  } catch (err) {
    if ((err as { name?: string }).name !== "LayerAlreadyExistsException") throw err;
  }
  return { digest, size: bytes.byteLength };
}

/**
 * Uploads valid OCI/Docker v2 config and layer blobs through the ECR API and registers
 * an image manifest tag so learners can test ECR + ECS workflows without Docker installed.
 */
export async function pushSampleImage(
  t: Target,
  input: {
    repositoryName: string;
    imageTag: string;
    architecture?: "amd64" | "arm64";
    exposedPort?: number;
    label?: string;
  },
) {
  const client = await ecr(t);
  const arch = input.architecture === "arm64" ? "arm64" : "amd64";
  const port = input.exposedPort && input.exposedPort >= 1 && input.exposedPort <= 65535 ? input.exposedPort : 8080;

  const layerBytes = new TextEncoder().encode(
    `Port9297 sample container layer: ${input.repositoryName}:${input.imageTag}${input.label ? ` (${input.label})` : ""}\n`,
  );
  const layerDigestForDiff = `sha256:${createHash("sha256").update(layerBytes).digest("hex")}`;

  const configObj = {
    architecture: arch,
    os: "linux",
    config: {
      Cmd: ["/bin/sh", "-c", "sleep infinity"],
      ExposedPorts: { [`${port}/tcp`]: {} },
      Labels: {
        "org.port9297.repository": input.repositoryName,
        "org.port9297.tag": input.imageTag,
        ...(input.label ? { "org.port9297.note": input.label } : {}),
      },
    },
    rootfs: {
      type: "layers",
      diff_ids: [layerDigestForDiff],
    },
  };
  const configBytes = new TextEncoder().encode(JSON.stringify(configObj));

  const [configBlob, layerBlob] = await Promise.all([
    uploadBlob(client, input.repositoryName, configBytes),
    uploadBlob(client, input.repositoryName, layerBytes),
  ]);

  const manifest = JSON.stringify({
    schemaVersion: 2,
    mediaType: "application/vnd.docker.distribution.manifest.v2+json",
    config: {
      mediaType: "application/vnd.docker.container.image.v1+json",
      size: configBlob.size,
      digest: configBlob.digest,
    },
    layers: [
      {
        mediaType: "application/vnd.docker.image.rootfs.diff.tar.gzip",
        size: layerBlob.size,
        digest: layerBlob.digest,
      },
    ],
  });

  const putRes = await client.send(
    new PutImageCommand({
      repositoryName: input.repositoryName,
      imageTag: input.imageTag,
      imageManifest: manifest,
      imageManifestMediaType: "application/vnd.docker.distribution.manifest.v2+json",
    }),
  );

  return {
    digest: putRes.image?.imageId?.imageDigest ?? "",
    imageTag: putRes.image?.imageId?.imageTag ?? input.imageTag,
  };
}

export async function deleteImages(
  t: Target,
  input: { repositoryName: string; imageIds: { imageDigest?: string; imageTag?: string }[] },
) {
  const client = await ecr(t);
  await client.send(
    new BatchDeleteImageCommand({
      repositoryName: input.repositoryName,
      imageIds: input.imageIds,
    }),
  );
}

export async function deleteRepository(t: Target, input: { name: string; force?: boolean }) {
  const client = await ecr(t);
  await client.send(new DeleteRepositoryCommand({ repositoryName: input.name, force: input.force !== false }));
}
