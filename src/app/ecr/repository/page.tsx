"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import Textarea from "@cloudscape-design/components/textarea";
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import {
  ContainersTagsTab,
  copyable,
  ecrCrumbs,
  ecrRepoHref,
  PushSampleImageModal,
  refreshContainers,
  ViewPushCommandsModal,
} from "@/components/containers";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { formatBytes, formatDate } from "@/lib/format";
import {
  lifecyclePolicyJsonError,
  policyJsonOrEmptyError,
  type EcrImageSummary,
  type EcrRepositoryDetails,
} from "@/lib/containers";

export default function EcrRepositoryDetailPage() {
  return (
    <Suspense>
      <EcrRepositoryDetailView />
    </Suspense>
  );
}

function EcrRepositoryDetailView() {
  const router = useRouter();
  const params = useSearchParams();
  const name = params.get("name") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "images");
  const run = useAction();

  const { data, error, isLoading, mutate } = useApi<EcrRepositoryDetails>(
    name ? `/api/ecr/repository?name=${encodeURIComponent(name)}` : null,
  );

  const [viewingPush, setViewingPush] = useState(false);
  const [pushingSample, setPushingSample] = useState(false);
  const [editingLifecycle, setEditingLifecycle] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState(false);
  const [editingSettings, setEditingSettings] = useState(false);
  const [deletingImage, setDeletingImage] = useState<EcrImageSummary | null>(null);
  const [deletingRepo, setDeletingRepo] = useState(false);

  useBreadcrumbs(ecrCrumbs({ text: data?.name || name || "Repository", href: ecrRepoHref(name) }));

  if (isLoading) return <StatusIndicator type="loading">Loading repository</StatusIndicator>;
  if (error || !data) {
    return (
      <Alert type="error" header="Couldn't load ECR repository">
        {error?.message}
      </Alert>
    );
  }

  const repo = data;

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button onClick={() => setViewingPush(true)}>View push commands</Button>
            <Button variant="primary" onClick={() => setPushingSample(true)}>
              Push sample image
            </Button>
            <Button onClick={() => setDeletingRepo(true)}>Delete</Button>
          </SpaceBetween>
        }
      >
        {repo.name}
      </Header>

      <Container header={<Header variant="h2">Repository summary</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Repository URI">{copyable(repo.uri)}</Field>
          <Field label="ARN">{copyable(repo.arn)}</Field>
          <Field label="Tag immutability">{repo.tagMutability === "IMMUTABLE" ? "Immutable" : "Mutable"}</Field>
          <Field label="Scan on push">{repo.scanOnPush ? "Enabled" : "Disabled"}</Field>
          <Field label="Encryption">{repo.encryptionType}</Field>
          <Field label="Created">{formatDate(repo.createdAt)}</Field>
        </ColumnLayout>
      </Container>

      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "images",
            label: `Images (${repo.images.length})`,
            content: (
              <Table
                items={repo.images}
                trackBy="digest"
                header={
                  <Header
                    variant="h2"
                    counter={`(${repo.images.length})`}
                    actions={
                      <Button variant="primary" onClick={() => setPushingSample(true)}>
                        Push sample image
                      </Button>
                    }
                  >
                    Images
                  </Header>
                }
                columnDefinitions={[
                  {
                    id: "tags",
                    header: "Image tag(s)",
                    cell: (img) => (img.tags.length ? img.tags.join(", ") : "<untagged>"),
                  },
                  {
                    id: "uri",
                    header: "Image URI",
                    cell: (img) => copyable(img.tags[0] ? `${repo.uri}:${img.tags[0]}` : `${repo.uri}@${img.digest}`),
                  },
                  { id: "digest", header: "Artifact digest", cell: (img) => copyable(img.digest) },
                  { id: "size", header: "Size", cell: (img) => formatBytes(img.sizeBytes) },
                  { id: "pushed", header: "Pushed at", cell: (img) => formatDate(img.pushedAt) },
                  {
                    id: "actions",
                    header: "Actions",
                    cell: (img) => {
                      const imageUri = img.tags[0] ? `${repo.uri}:${img.tags[0]}` : `${repo.uri}@${img.digest}`;
                      return (
                        <SpaceBetween direction="horizontal" size="xs">
                          <ConsoleLink href={`/ecs/task-definitions/create?image=${encodeURIComponent(imageUri)}`}>
                            Deploy in ECS
                          </ConsoleLink>
                          <Button variant="inline-link" onClick={() => setDeletingImage(img)}>
                            Delete
                          </Button>
                        </SpaceBetween>
                      );
                    },
                  },
                ]}
                empty={
                  <Box textAlign="center">
                    <SpaceBetween size="xs">
                      <b>No images pushed yet</b>
                      <Box color="text-body-secondary">
                        Use View push commands with Docker or click Push sample image to register an OCI image directly.
                      </Box>
                      <Button onClick={() => setPushingSample(true)}>Push sample image</Button>
                    </SpaceBetween>
                  </Box>
                }
              />
            ),
          },
          {
            id: "lifecycle",
            label: "Lifecycle policy",
            content: (
              <Container
                header={
                  <Header
                    variant="h2"
                    actions={
                      <Button onClick={() => setEditingLifecycle(true)}>
                        {repo.lifecyclePolicy ? "Edit lifecycle policy" : "Create lifecycle policy"}
                      </Button>
                    }
                  >
                    Lifecycle policy
                  </Header>
                }
              >
                {repo.lifecyclePolicy ? (
                  <CodeBlock label="Lifecycle policy JSON" code={repo.lifecyclePolicy} />
                ) : (
                  <Box color="text-body-secondary">No lifecycle policy configured for this repository.</Box>
                )}
              </Container>
            ),
          },
          {
            id: "permissions",
            label: "Permissions",
            content: (
              <Container
                header={
                  <Header
                    variant="h2"
                    actions={
                      <Button onClick={() => setEditingPolicy(true)}>
                        {repo.repositoryPolicy ? "Edit policy JSON" : "Create policy JSON"}
                      </Button>
                    }
                  >
                    Repository permissions policy
                  </Header>
                }
              >
                {repo.repositoryPolicy ? (
                  <CodeBlock label="Repository policy JSON" code={repo.repositoryPolicy} />
                ) : (
                  <Box color="text-body-secondary">No repository policy attached.</Box>
                )}
              </Container>
            ),
          },
          {
            id: "settings",
            label: "Settings & tags",
            content: (
              <SpaceBetween size="l">
                <Container
                  header={
                    <Header variant="h2" actions={<Button onClick={() => setEditingSettings(true)}>Edit settings</Button>}>
                      Repository settings
                    </Header>
                  }
                >
                  <ColumnLayout columns={3} variant="text-grid">
                    <Field label="Tag immutability">{repo.tagMutability === "IMMUTABLE" ? "Immutable" : "Mutable"}</Field>
                    <Field label="Scan on push">{repo.scanOnPush ? "Enabled" : "Disabled"}</Field>
                    <Field label="Encryption">{repo.encryptionType}</Field>
                  </ColumnLayout>
                </Container>
                <ContainersTagsTab
                  endpoint="/api/ecr/repository"
                  name={repo.name}
                  tags={repo.tags}
                  onSaved={() => void mutate()}
                />
              </SpaceBetween>
            ),
          },
        ]}
      />

      {viewingPush && (
        <ViewPushCommandsModal name={repo.name} commands={repo.pushCommands} onDismiss={() => setViewingPush(false)} />
      )}

      {pushingSample && (
        <PushSampleImageModal
          repositoryName={repo.name}
          onDismiss={() => setPushingSample(false)}
          onDone={() => {
            setPushingSample(false);
            void mutate();
          }}
        />
      )}

      {editingLifecycle && (
        <EditLifecycleModal
          repo={repo}
          onDismiss={() => setEditingLifecycle(false)}
          onDone={() => {
            setEditingLifecycle(false);
            void mutate();
          }}
        />
      )}

      {editingPolicy && (
        <EditRepoPolicyModal
          repo={repo}
          onDismiss={() => setEditingPolicy(false)}
          onDone={() => {
            setEditingPolicy(false);
            void mutate();
          }}
        />
      )}

      {editingSettings && (
        <EditRepoSettingsModal
          repo={repo}
          onDismiss={() => setEditingSettings(false)}
          onDone={() => {
            setEditingSettings(false);
            void mutate();
          }}
        />
      )}

      {deletingImage && (
        <ConfirmModal
          visible
          title="Delete image"
          confirmLabel="Delete"
          onDismiss={() => setDeletingImage(null)}
          onConfirm={async () => {
            const res = await run(
              () =>
                api("/api/ecr/repository", {
                  method: "POST",
                  body: JSON.stringify({
                    action: "delete-images",
                    name: repo.name,
                    imageIds: [{ imageDigest: deletingImage.digest }],
                  }),
                }),
              "Image deleted.",
            );
            if (res.ok) {
              setDeletingImage(null);
              await mutate();
            }
          }}
        >
          <Box>
            Delete image <b>{deletingImage.tags.join(", ") || deletingImage.digest}</b> from <b>{repo.name}</b>?
          </Box>
        </ConfirmModal>
      )}

      {deletingRepo && (
        <ConfirmModal
          visible
          title={`Delete repository ${repo.name}`}
          confirmLabel="Delete"
          confirmPhrase={repo.name}
          onDismiss={() => setDeletingRepo(false)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/ecr/repository?name=${encodeURIComponent(repo.name)}&force=true`, { method: "DELETE" }),
              `Repository ${repo.name} deleted.`,
              { successPath: "/ecr" },
            );
            if (res.ok) {
              await refreshContainers();
              router.push("/ecr");
            }
          }}
        >
          <Box>
            Force-delete repository <b>{repo.name}</b> and all its images?
          </Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

function EditLifecycleModal(props: { repo: EcrRepositoryDetails; onDismiss: () => void; onDone: () => void }) {
  const defaultPolicy = JSON.stringify(
    {
      rules: [
        {
          rulePriority: 1,
          description: "Keep last 10 images",
          selection: { tagStatus: "any", countType: "imageCountMoreThan", countNumber: 10 },
          action: { type: "expire" },
        },
      ],
    },
    null,
    2,
  );
  const [text, setText] = useState(props.repo.lifecyclePolicy ?? defaultPolicy);
  const problem = lifecyclePolicyJsonError(text);

  return (
    <FormModal
      title="Edit lifecycle policy"
      submitLabel={text.trim() ? "Save policy" : "Delete policy"}
      size="large"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/ecr/repository", {
              method: "PATCH",
              body: JSON.stringify({ name: props.repo.name, kind: "lifecycle", policyText: text }),
            }),
          text.trim() ? "Lifecycle policy saved." : "Lifecycle policy deleted.",
          { inlineError: true },
        );
        if (res.ok) props.onDone();
        return res;
      }}
    >
      <FormField label="Lifecycle policy JSON" description="Leave blank and submit to delete the lifecycle policy.">
        <Textarea rows={12} value={text} onChange={({ detail }) => setText(detail.value)} />
      </FormField>
    </FormModal>
  );
}

function EditRepoPolicyModal(props: { repo: EcrRepositoryDetails; onDismiss: () => void; onDone: () => void }) {
  const defaultPolicy = JSON.stringify(
    {
      Version: "2012-10-17",
      Statement: [
        {
          Sid: "AllowAccountPull",
          Effect: "Allow",
          Principal: { AWS: "000000000000" },
          Action: ["ecr:GetDownloadUrlForLayer", "ecr:BatchGetImage", "ecr:BatchCheckLayerAvailability"],
        },
      ],
    },
    null,
    2,
  );
  const [text, setText] = useState(props.repo.repositoryPolicy ?? defaultPolicy);
  const problem = policyJsonOrEmptyError(text);

  return (
    <FormModal
      title="Edit repository policy"
      submitLabel={text.trim() ? "Save policy" : "Delete policy"}
      size="large"
      problem={problem}
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api("/api/ecr/repository", {
              method: "PATCH",
              body: JSON.stringify({ name: props.repo.name, kind: "policy", policyText: text }),
            }),
          text.trim() ? "Repository policy saved." : "Repository policy deleted.",
          { inlineError: true },
        );
        if (res.ok) props.onDone();
        return res;
      }}
    >
      <FormField label="Repository policy JSON" description="Leave blank and submit to delete the repository policy.">
        <Textarea rows={12} value={text} onChange={({ detail }) => setText(detail.value)} />
      </FormField>
    </FormModal>
  );
}

function EditRepoSettingsModal(props: { repo: EcrRepositoryDetails; onDismiss: () => void; onDone: () => void }) {
  const [mutability, setMutability] = useState<"MUTABLE" | "IMMUTABLE">(props.repo.tagMutability);
  const [scanOnPush, setScanOnPush] = useState(props.repo.scanOnPush);

  return (
    <FormModal
      title="Edit repository settings"
      submitLabel="Save changes"
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          async () => {
            await api("/api/ecr/repository", {
              method: "PATCH",
              body: JSON.stringify({ name: props.repo.name, kind: "mutability", tagMutability: mutability }),
            });
            await api("/api/ecr/repository", {
              method: "PATCH",
              body: JSON.stringify({ name: props.repo.name, kind: "scanning", scanOnPush }),
            });
          },
          "Repository settings updated.",
          { inlineError: true },
        );
        if (res.ok) {
          await refreshContainers();
          props.onDone();
        }
        return res;
      }}
    >
      <FormField label="Tag immutability">
        <RadioGroup
          value={mutability}
          onChange={({ detail }) => setMutability(detail.value === "IMMUTABLE" ? "IMMUTABLE" : "MUTABLE")}
          items={[
            { value: "MUTABLE", label: "Mutable" },
            { value: "IMMUTABLE", label: "Immutable" },
          ]}
        />
      </FormField>
      <Checkbox checked={scanOnPush} onChange={({ detail }) => setScanOnPush(detail.checked)}>
        Scan on push
      </Checkbox>
    </FormModal>
  );
}
