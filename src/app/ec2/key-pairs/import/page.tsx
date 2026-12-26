"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import FileUpload from "@cloudscape-design/components/file-upload";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Textarea from "@cloudscape-design/components/textarea";
import { ec2Crumbs } from "@/components/ec2";
import { invalidate } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { keyPairNameError, MAX_TAGS, publicKeyError, tagsError, type TagPair } from "@/lib/ec2";

export default function ImportKeyPairPage() {
  useBreadcrumbs(ec2Crumbs("key-pairs", { text: "Import key pair", href: "/ec2/key-pairs/import" }));
  const router = useRouter();
  const run = useAction();
  const [name, setName] = useState("");
  const [publicKey, setPublicKey] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const problem = keyPairNameError(name) ?? publicKeyError(publicKey) ?? tagsError(tags);
  const submit = async () => {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    const r = await run(
      () => api("/api/ec2/key-pairs/import", { method: "POST", body: JSON.stringify({ name, publicKey, tags }) }),
      `Successfully imported key pair ${name}.`,
      { inlineError: true, successPath: "/ec2/key-pairs" },
    );
    setBusy(false);
    if (r.ok) {
      await Promise.all([invalidate("/api/ec2/key-pairs"), invalidate("/api/ec2/dashboard")]);
      router.push("/ec2/key-pairs");
    } else setFailure(r.error);
  };
  return (
    <Form
      header={<Header variant="h1" description="Import a public key that you created with a third-party tool, such as ssh-keygen. EC2 keeps the public key; you keep the private key.">Import key pair</Header>}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/ec2/key-pairs")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={submit}>
            Import key pair
          </Button>
        </SpaceBetween>
      }
      errorText={touched && problem ? problem : undefined}
    >
      <SpaceBetween size="l">
        <ActionErrorAlert error={failure} />
        <Container header={<Header variant="h2">Key pair</Header>}>
          <SpaceBetween size="l">
            <FormField label="Name" constraintText="The name can include up to 255 ASCII characters. It can't include leading or trailing spaces." errorText={touched ? keyPairNameError(name) : null}>
              <Input value={name} placeholder="Enter key pair name" onChange={({ detail }) => setName(detail.value)} ariaLabel="Key pair name" />
            </FormField>
            <FormField label="Public key contents" description="Choose a public key file, or paste its contents." errorText={touched ? publicKeyError(publicKey) : null}>
              <SpaceBetween size="s">
                <FileUpload
                  value={files}
                  onChange={async ({ detail }) => {
                    setFiles(detail.value);
                    if (detail.value[0]) setPublicKey(await detail.value[0].text());
                  }}
                  i18nStrings={{
                    uploadButtonText: () => "Browse",
                    dropzoneText: () => "Drop a public key file",
                    removeFileAriaLabel: () => "Remove file",
                    limitShowFewer: "Show fewer files",
                    limitShowMore: "Show more files",
                    errorIconAriaLabel: "Error",
                  }}
                  accept=".pub,.pem,.txt"
                />
                <Textarea value={publicKey} rows={6} placeholder="ssh-ed25519 AAAA..." onChange={({ detail }) => setPublicKey(detail.value)} ariaLabel="Public key contents" />
              </SpaceBetween>
            </FormField>
          </SpaceBetween>
        </Container>
        <Container header={<Header variant="h2">Tags - optional</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={MAX_TAGS} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
