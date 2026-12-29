"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { ecrCrumbs, ecrRepoHref, refreshContainers } from "@/components/containers";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { tagsError } from "@/lib/ec2";
import { ecrRepositoryNameError, type TagPair } from "@/lib/containers";

export default function CreateEcrRepositoryPage() {
  useBreadcrumbs(ecrCrumbs({ text: "Create repository", href: "/ecr/create" }));
  const router = useRouter();
  const run = useAction();

  const { data: kmsData } = useApi<{ keys: { id: string; arn: string; alias?: string; description?: string }[] }>(
    "/api/dynamodb/resources?type=kms",
  );

  const [name, setName] = useState("");
  const [tagMutability, setTagMutability] = useState<"MUTABLE" | "IMMUTABLE">("MUTABLE");
  const [scanOnPush, setScanOnPush] = useState(true);
  const [encryptionType, setEncryptionType] = useState<"AES256" | "KMS">("AES256");
  const [kmsKey, setKmsKey] = useState("");
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const problem = ecrRepositoryNameError(name.trim()) || tagsError(tags);
  const keyOptions = (kmsData?.keys ?? []).map((k) => ({
    value: k.arn,
    label: k.alias || k.id,
    description: k.description || k.arn,
  }));

  async function onSubmit() {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    setError(null);
    const res = await run(
      () =>
        api<{ name: string }>("/api/ecr/repositories", {
          method: "POST",
          body: JSON.stringify({
            name: name.trim(),
            tagMutability,
            scanOnPush,
            encryptionType,
            kmsKey: encryptionType === "KMS" ? kmsKey || undefined : undefined,
            tags,
          }),
        }),
      (r) => `ECR repository ${r.name} created.`,
      { inlineError: true, successPath: "/ecr/repository" },
    );
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    await refreshContainers();
    router.push(ecrRepoHref(res.value.name));
  }

  return (
    <Form
      header={<Header variant="h1">Create repository</Header>}
      errorText={touched && problem ? problem : undefined}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/ecr")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void onSubmit()}>
            Create repository
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={error} />

        <Container header={<Header variant="h2">General settings</Header>}>
          <SpaceBetween size="m">
            <FormField
              label="Repository name"
              constraintText="2 to 256 lowercase letters, digits, ., _, -, and optional namespace / (e.g. web/api)."
              errorText={touched ? (ecrRepositoryNameError(name.trim()) ?? undefined) : undefined}
            >
              <Input value={name} placeholder="web/api" onChange={({ detail }) => setName(detail.value)} />
            </FormField>

            <FormField label="Tag immutability">
              <RadioGroup
                value={tagMutability}
                onChange={({ detail }) => setTagMutability(detail.value === "IMMUTABLE" ? "IMMUTABLE" : "MUTABLE")}
                items={[
                  { value: "MUTABLE", label: "Mutable", description: "Image tags can be overwritten by subsequent pushes." },
                  { value: "IMMUTABLE", label: "Immutable", description: "Prevents existing image tags from being overwritten." },
                ]}
              />
            </FormField>

            <Checkbox checked={scanOnPush} onChange={({ detail }) => setScanOnPush(detail.checked)}>
              Scan on push
            </Checkbox>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Encryption settings</Header>}>
          <SpaceBetween size="m">
            <RadioGroup
              value={encryptionType}
              onChange={({ detail }) => setEncryptionType(detail.value === "KMS" ? "KMS" : "AES256")}
              items={[
                { value: "AES256", label: "AES-256 (default)" },
                { value: "KMS", label: "KMS encryption" },
              ]}
            />
            {encryptionType === "KMS" && (
              <FormField label="KMS key (optional — defaults to aws/ecr)">
                <Select
                  selectedOption={keyOptions.find((o) => o.value === kmsKey) ?? null}
                  options={keyOptions}
                  placeholder="Default AWS managed key"
                  empty="No customer managed KMS keys"
                  onChange={({ detail }) => setKmsKey(detail.selectedOption.value ?? "")}
                />
              </FormField>
            )}
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Tags — optional</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
