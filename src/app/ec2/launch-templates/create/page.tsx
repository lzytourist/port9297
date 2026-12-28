"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Textarea from "@cloudscape-design/components/textarea";
import { ec2Crumbs, typeOption, useInstanceTypes } from "@/components/ec2";
import { ltHref, refreshElbAsg } from "@/components/elb-asg";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { defaultImage, imageTitle, VOLUME_TYPES, type Image, type KeyPair, type SecurityGroup } from "@/lib/ec2";
import { launchTemplateNameError, type TagPair } from "@/lib/elb-asg";

export default function CreateLaunchTemplatePage() {
  useBreadcrumbs(ec2Crumbs("launch-templates", { text: "Create launch template", href: "/ec2/launch-templates/create" }));
  const router = useRouter();
  const run = useAction();

  const { data: pubImages } = useApi<{ images: Image[] }>("/api/ec2/images?owner=public");
  const { data: typesData } = useInstanceTypes();
  const { data: keyData } = useApi<{ keyPairs: KeyPair[] }>("/api/ec2/key-pairs");
  const { data: sgData } = useApi<{ groups: SecurityGroup[] }>("/api/ec2/security-groups");

  const [name, setName] = useState("");
  const [versionDescription, setVersionDescription] = useState("Initial version");
  const [imageId, setImageId] = useState("");
  const [instanceType, setInstanceType] = useState("t3.micro");
  const [keyName, setKeyName] = useState("");
  const [securityGroupIds, setSecurityGroupIds] = useState<string[]>([]);
  const [volumeSize, setVolumeSize] = useState(8);
  const [volumeType, setVolumeType] = useState("gp3");
  const [userData, setUserData] = useState("");
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const images = (pubImages?.images ?? []).filter((i) => i.rootDeviceType === "ebs" && i.state === "available");
  const effectiveImageId = imageId || defaultImage(images)?.id || images[0]?.id || "";
  const imageOptions = images.map((i) => ({ value: i.id, label: `${imageTitle(i)} (${i.id})`, description: `${i.architecture} · ${i.name}` }));
  const typeOptions = (typesData?.types ?? []).map(typeOption);
  const keyOptions = [{ value: "", label: "Don't include in launch template" }, ...(keyData?.keyPairs ?? []).map((k) => ({ value: k.name, label: k.name }))];
  const sgOptions = (sgData?.groups ?? []).map((g) => ({ value: g.id, label: `${g.name} (${g.id})`, description: g.vpcId }));

  const problem =
    launchTemplateNameError(name.trim()) ||
    (!effectiveImageId ? "Choose an AMI." : null) ||
    (!instanceType ? "Choose an instance type." : null);

  async function onSubmit() {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    const res = await run(
      () =>
        api<{ id: string; name: string }>("/api/ec2/launch-templates", {
          method: "POST",
          body: JSON.stringify({
            name: name.trim(),
            versionDescription: versionDescription.trim() || undefined,
            data: {
              imageId: effectiveImageId,
              instanceType,
              keyName: keyName || undefined,
              securityGroupIds,
              volumeSize,
              volumeType,
              userData: userData || undefined,
            },
            tags,
          }),
        }),
      (r) => `Launch template ${r.name} created.`,
      { inlineError: true, successPath: "/ec2/launch-templates/template" },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    await refreshElbAsg();
    router.push(ltHref(res.value.id));
  }

  return (
    <Form
      header={<Header variant="h1">Create launch template</Header>}
      errorText={touched && problem ? problem : undefined}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/ec2/launch-templates")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={onSubmit}>
            Create launch template
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={error} />

        <Container header={<Header variant="h2">Launch template name and description</Header>}>
          <ColumnLayout columns={2}>
            <FormField label="Launch template name" description="3 to 128 characters.">
              <Input value={name} placeholder="web-server-lt" onChange={({ detail }) => setName(detail.value)} />
            </FormField>
            <FormField label="Template version description">
              <Input value={versionDescription} onChange={({ detail }) => setVersionDescription(detail.value)} />
            </FormField>
          </ColumnLayout>
        </Container>

        <Container header={<Header variant="h2">Application and OS Images (AMI) & Instance type</Header>}>
          <SpaceBetween size="m">
            <FormField label="Amazon Machine Image (AMI)">
              <Select
                selectedOption={imageOptions.find((o) => o.value === effectiveImageId) ?? null}
                options={imageOptions}
                filteringType="auto"
                placeholder="Select an AMI"
                onChange={({ detail }) => setImageId(detail.selectedOption.value ?? "")}
              />
            </FormField>
            <ColumnLayout columns={2}>
              <FormField label="Instance type">
                <Select
                  selectedOption={typeOptions.find((o) => o.value === instanceType) ?? { value: instanceType, label: instanceType }}
                  options={typeOptions}
                  filteringType="auto"
                  onChange={({ detail }) => setInstanceType(detail.selectedOption.value ?? "t3.micro")}
                />
              </FormField>
              <FormField label="Key pair (optional)">
                <Select
                  selectedOption={keyOptions.find((o) => o.value === keyName) ?? keyOptions[0]}
                  options={keyOptions}
                  onChange={({ detail }) => setKeyName(detail.selectedOption.value ?? "")}
                />
              </FormField>
            </ColumnLayout>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Network, storage & user data</Header>}>
          <SpaceBetween size="m">
            <FormField label="Security groups (optional)">
              <Multiselect
                selectedOptions={sgOptions.filter((o) => securityGroupIds.includes(o.value))}
                options={sgOptions}
                placeholder="Select security groups"
                onChange={({ detail }) => setSecurityGroupIds(detail.selectedOptions.map((o) => o.value!).filter(Boolean))}
              />
            </FormField>
            <ColumnLayout columns={2}>
              <FormField label="Root volume size (GiB)">
                <Input type="number" value={String(volumeSize)} onChange={({ detail }) => setVolumeSize(Number(detail.value))} />
              </FormField>
              <FormField label="Volume type">
                <Select
                  selectedOption={{ value: volumeType, label: volumeType }}
                  options={VOLUME_TYPES.map((v) => ({ value: v.value, label: v.label }))}
                  onChange={({ detail }) => setVolumeType(detail.selectedOption.value ?? "gp3")}
                />
              </FormField>
            </ColumnLayout>
            <FormField label="User data (optional)" description="Startup script run on instance boot (automatically base64-encoded).">
              <Textarea rows={5} value={userData} placeholder="#!/bin/bash" onChange={({ detail }) => setUserData(detail.value)} />
            </FormField>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Resource tags</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
