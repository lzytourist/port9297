"use client";

import { Suspense, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { invalidate } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { EncryptionPicker, encryptionSetting, type EncryptionChoice } from "@/components/s3";
import { api } from "@/lib/api";
import { folderHref, pathCrumbs } from "@/lib/s3";
import { folderNameError } from "@/lib/validation";

export default function CreateFolderPage() {
  return (
    <Suspense>
      <CreateFolder />
    </Suspense>
  );
}

function CreateFolder() {
  const { bucket } = useParams<{ bucket: string }>();
  const prefix = useSearchParams().get("prefix") ?? "";
  useBreadcrumbs([...pathCrumbs(bucket, prefix), { text: "Create folder", href: `/s3/buckets/${bucket}/create-folder` }]);
  const router = useRouter();
  const run = useAction();
  const [name, setName] = useState("");
  const [specify, setSpecify] = useState(false);
  const [encryption, setEncryption] = useState<EncryptionChoice>({ mode: "override", type: "AES256", kmsKeyId: "" });
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = folderNameError(name);

  return (
    <ContentLayout
      header={
        <Header variant="h1" description="Use folders to group objects in buckets. When you create a folder, S3 creates an object using the name that you specify followed by a slash (/). This object then appears as a folder in the console.">
          Create folder
        </Header>
      }
    >
      <Form
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(folderHref(bucket, prefix))}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const done = await run(
                  () =>
                    api(`/api/s3/buckets/${bucket}/folders`, {
                      method: "POST",
                      body: JSON.stringify({ prefix, name, settings: specify ? { encryption: encryptionSetting(encryption) } : undefined }),
                    }),
                  `Successfully created folder "${name}".`,
                  { successPath: `/s3/buckets/${bucket}`, inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  await invalidate(`/api/s3/buckets/${bucket}/objects`);
                  router.push(folderHref(bucket, prefix));
                } else setError(done.error);
              }}
            >
              Create folder
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Folder</Header>}>
            <FormField
              label="Folder name"
              constraintText='Folder names can&#39;t contain "/".'
              errorText={touched ? problem : undefined}
            >
              <Input value={name} autoFocus onChange={({ detail }) => setName(detail.value)} />
            </FormField>
          </Container>
          <Container
            header={
              <Header variant="h2" description="Server-side encryption protects data at rest.">
                Server-side encryption
              </Header>
            }
          >
            <SpaceBetween size="m">
              <Alert type="info">
                The following settings apply only to the new folder object and not to the objects contained within it.
              </Alert>
              <FormField label="Server-side encryption">
                <RadioGroup
                  value={specify ? "specify" : "none"}
                  onChange={({ detail }) => setSpecify(detail.value === "specify")}
                  items={[
                    { value: "none", label: "Don't specify an encryption key", description: "The bucket settings for default encryption are used to encrypt the folder object." },
                    { value: "specify", label: "Specify an encryption key", description: "The specified encryption key is used to encrypt the folder object." },
                  ]}
                />
              </FormField>
              {specify && (
                <EncryptionPicker
                  value={encryption}
                  onChange={(c) => setEncryption(c.mode === "bucket" ? { mode: "override", type: "AES256", kmsKeyId: "" } : c)}
                />
              )}
            </SpaceBetween>
          </Container>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
