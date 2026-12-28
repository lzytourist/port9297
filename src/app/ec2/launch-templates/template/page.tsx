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
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import Textarea from "@cloudscape-design/components/textarea";
import CodeBlock from "@/components/CodeBlock";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { ec2Crumbs, groupHref, imageHref, typeOption, useInstanceTypes } from "@/components/ec2";
import { copyable, ltHref, refreshElbAsg } from "@/components/elb-asg";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { LaunchTemplateDetails, LaunchTemplateVersionInfo } from "@/lib/elb-asg";

export default function LaunchTemplateDetailPage() {
  return (
    <Suspense>
      <LaunchTemplateDetailView />
    </Suspense>
  );
}

function LaunchTemplateDetailView() {
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const [tab, setTab] = useState(params.get("tab") ?? "details");
  const run = useAction();

  const { data, error, isLoading, mutate } = useApi<LaunchTemplateDetails>(
    id ? `/api/ec2/launch-template?id=${encodeURIComponent(id)}` : null,
  );
  const [selectedVerNum, setSelectedVerNum] = useState<number | null>(null);
  const [creatingVersion, setCreatingVersion] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useBreadcrumbs(ec2Crumbs("launch-templates", { text: data?.template.name || id || "Template", href: ltHref(id) }));

  if (isLoading) return <StatusIndicator type="loading">Loading launch template</StatusIndicator>;
  if (error || !data) {
    return (
      <Alert type="error" header="Couldn't load launch template">
        {error?.message}
      </Alert>
    );
  }

  const { template, versions } = data;
  const activeVersion =
    versions.find((v) => v.versionNumber === selectedVerNum) ??
    versions.find((v) => v.isDefault) ??
    versions[0];

  async function setDefault(version: number) {
    const res = await run(
      () =>
        api("/api/ec2/launch-template", {
          method: "POST",
          body: JSON.stringify({ id: template.id, action: "set-default", version: String(version) }),
        }),
      `Set version ${version} as default.`,
    );
    if (res.ok) await mutate();
  }

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
            <Button onClick={() => setCreatingVersion(true)}>Create new version</Button>
            <Button variant="primary" onClick={() => setLaunching(true)}>
              Launch instance from template
            </Button>
            <Button onClick={() => setDeleting(true)}>Delete</Button>
          </SpaceBetween>
        }
      >
        {template.name}
      </Header>

      <Container header={<Header variant="h2">Summary</Header>}>
        <ColumnLayout columns={4} variant="text-grid">
          <Field label="Launch template ID">{copyable(template.id)}</Field>
          <Field label="Default version">{template.defaultVersionNumber}</Field>
          <Field label="Latest version">{template.latestVersionNumber}</Field>
          <Field label="Created">{formatDate(template.createdAt)}</Field>
        </ColumnLayout>
      </Container>

      <Tabs
        activeTabId={tab}
        onChange={({ detail }) => setTab(detail.activeTabId)}
        tabs={[
          {
            id: "details",
            label: "Details",
            content: activeVersion ? (
              <SpaceBetween size="l">
                <Container
                  header={
                    <Header
                      variant="h2"
                      actions={
                        <Select
                          selectedOption={{ value: String(activeVersion.versionNumber), label: `Version ${activeVersion.versionNumber}${activeVersion.isDefault ? " (Default)" : ""}` }}
                          options={versions.map((v) => ({
                            value: String(v.versionNumber),
                            label: `Version ${v.versionNumber}${v.isDefault ? " (Default)" : ""}`,
                            description: v.description,
                          }))}
                          onChange={({ detail }) => setSelectedVerNum(Number(detail.selectedOption.value))}
                        />
                      }
                    >
                      Version {activeVersion.versionNumber} configuration
                    </Header>
                  }
                >
                  <ColumnLayout columns={3} variant="text-grid">
                    <Field label="Description">{activeVersion.description || "-"}</Field>
                    <Field label="AMI ID">
                      {activeVersion.data.imageId ? (
                        <ConsoleLink href={imageHref(activeVersion.data.imageId)}>{activeVersion.data.imageId}</ConsoleLink>
                      ) : (
                        "-"
                      )}
                    </Field>
                    <Field label="Instance type">{activeVersion.data.instanceType || "-"}</Field>
                    <Field label="Key pair">{activeVersion.data.keyName || "-"}</Field>
                    <Field label="Root volume">
                      {activeVersion.data.volumeSize ? `${activeVersion.data.volumeSize} GiB (${activeVersion.data.volumeType || "gp3"})` : "-"}
                    </Field>
                    <Field label="Security groups">
                      {activeVersion.data.securityGroupIds.length ? (
                        <SpaceBetween direction="horizontal" size="xs">
                          {activeVersion.data.securityGroupIds.map((sg) => (
                            <ConsoleLink key={sg} href={groupHref(sg)}>
                              {sg}
                            </ConsoleLink>
                          ))}
                        </SpaceBetween>
                      ) : (
                        "-"
                      )}
                    </Field>
                  </ColumnLayout>
                </Container>
                {activeVersion.data.userData && (
                  <Container header={<Header variant="h2">User data</Header>}>
                    <CodeBlock label="User data" code={activeVersion.data.userData} />
                  </Container>
                )}
              </SpaceBetween>
            ) : (
              <Box>No versions.</Box>
            ),
          },
          {
            id: "versions",
            label: `Versions (${versions.length})`,
            content: (
              <Table
                items={versions}
                trackBy="versionNumber"
                header={
                  <Header
                    variant="h2"
                    counter={`(${versions.length})`}
                    actions={<Button onClick={() => setCreatingVersion(true)}>Create new version</Button>}
                  >
                    Template versions
                  </Header>
                }
                columnDefinitions={[
                  { id: "ver", header: "Version", cell: (v) => `${v.versionNumber}${v.isDefault ? " (Default)" : ""}` },
                  { id: "desc", header: "Description", cell: (v) => v.description || "-" },
                  { id: "type", header: "Instance type", cell: (v) => v.data.instanceType || "-" },
                  { id: "ami", header: "AMI ID", cell: (v) => v.data.imageId || "-" },
                  { id: "created", header: "Created", cell: (v) => formatDate(v.createdAt) },
                  {
                    id: "act",
                    header: "Actions",
                    cell: (v) =>
                      !v.isDefault ? (
                        <Button variant="inline-link" onClick={() => void setDefault(v.versionNumber)}>
                          Set as default
                        </Button>
                      ) : (
                        "Default"
                      ),
                  },
                ]}
              />
            ),
          },
        ]}
      />

      {creatingVersion && activeVersion && (
        <CreateVersionModal
          templateId={template.id}
          baseVersion={activeVersion}
          onDismiss={() => setCreatingVersion(false)}
          onDone={() => {
            setCreatingVersion(false);
            void mutate();
          }}
        />
      )}

      {launching && (
        <FormModal
          title={`Launch instance from ${template.name}`}
          submitLabel="Launch"
          onDismiss={() => setLaunching(false)}
          onSubmit={async (r) => {
            const res = await r(
              () =>
                api<{ instanceIds: string[] }>("/api/ec2/launch-template", {
                  method: "POST",
                  body: JSON.stringify({
                    id: template.id,
                    action: "launch",
                    version: String(activeVersion?.versionNumber ?? "$Default"),
                    count: 1,
                  }),
                }),
              (val) => `Launched instance ${val.instanceIds.join(", ")}.`,
              { inlineError: true, successPath: "/ec2/instances" },
            );
            if (res.ok) {
              await refreshElbAsg();
              router.push("/ec2/instances");
            }
            return res;
          }}
        >
          <Box>
            Launch 1 EC2 instance using <b>{template.name}</b> version <b>{activeVersion?.versionNumber ?? "$Default"}</b>?
          </Box>
        </FormModal>
      )}

      {deleting && (
        <ConfirmModal
          visible
          title={`Delete launch template ${template.name}`}
          confirmLabel="Delete"
          confirmPhrase={template.name}
          onDismiss={() => setDeleting(false)}
          onConfirm={async () => {
            const res = await run(
              () => api(`/api/ec2/launch-template?id=${encodeURIComponent(template.id)}`, { method: "DELETE" }),
              `Launch template ${template.name} deleted.`,
              { successPath: "/ec2/launch-templates" },
            );
            if (res.ok) {
              await refreshElbAsg();
              router.push("/ec2/launch-templates");
            }
          }}
        >
          <Box>Permanently delete launch template <b>{template.name}</b>?</Box>
        </ConfirmModal>
      )}
    </SpaceBetween>
  );
}

function CreateVersionModal(props: {
  templateId: string;
  baseVersion: LaunchTemplateVersionInfo;
  onDismiss: () => void;
  onDone: () => void;
}) {
  const { data: typesData } = useInstanceTypes();
  const [description, setDescription] = useState("");
  const [instanceType, setInstanceType] = useState(props.baseVersion.data.instanceType ?? "t3.micro");
  const [userData, setUserData] = useState(props.baseVersion.data.userData ?? "");
  const [setDefault, setSetDefault] = useState(true);
  const typeOptions = (typesData?.types ?? []).map(typeOption);

  return (
    <FormModal
      title="Create new launch template version"
      submitLabel="Create version"
      onDismiss={props.onDismiss}
      onSubmit={async (run) => {
        const res = await run(
          () =>
            api<{ versionNumber: number }>("/api/ec2/launch-template", {
              method: "POST",
              body: JSON.stringify({
                id: props.templateId,
                action: "create-version",
                sourceVersion: String(props.baseVersion.versionNumber),
                versionDescription: description.trim() || undefined,
                setDefault,
                data: { ...props.baseVersion.data, instanceType, userData: userData || undefined },
              }),
            }),
          (r) => `Created template version ${r.versionNumber}.`,
          { inlineError: true },
        );
        if (res.ok) {
          await refreshElbAsg();
          props.onDone();
        }
        return res;
      }}
    >
      <FormField label="Version description">
        <Input value={description} placeholder="Updated instance type" onChange={({ detail }) => setDescription(detail.value)} />
      </FormField>
      <FormField label="Instance type">
        <Select
          selectedOption={typeOptions.find((o) => o.value === instanceType) ?? { value: instanceType, label: instanceType }}
          options={typeOptions}
          filteringType="auto"
          onChange={({ detail }) => setInstanceType(detail.selectedOption.value ?? instanceType)}
        />
      </FormField>
      <FormField label="User data (optional)">
        <Textarea rows={4} value={userData} onChange={({ detail }) => setUserData(detail.value)} />
      </FormField>
      <Checkbox checked={setDefault} onChange={({ detail }) => setSetDefault(detail.checked)}>
        Set as default version
      </Checkbox>
    </FormModal>
  );
}
