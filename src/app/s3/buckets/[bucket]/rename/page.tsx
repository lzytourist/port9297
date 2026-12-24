"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { invalidate } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { Field, useSelection } from "@/components/s3";
import { useCopySettings } from "@/components/s3-copy";
import { api } from "@/lib/api";
import { baseName } from "@/lib/format";
import { folderHref, pathCrumbs, s3Uri } from "@/lib/s3";

export default function RenamePage() {
  const { bucket } = useParams<{ bucket: string }>();
  const selection = useSelection(bucket);
  const key = selection?.keys.length === 1 ? selection.keys[0] : null;
  const prefix = key ? key.slice(0, key.lastIndexOf("/") + 1) : "";
  useBreadcrumbs([...pathCrumbs(bucket, prefix), { text: "Rename object", href: `/s3/buckets/${bucket}/rename` }]);
  if (!key) return <StatusIndicator type="loading">Loading</StatusIndicator>;
  return <RenameForm bucket={bucket} objectKey={key} prefix={prefix} />;
}

function RenameForm({ bucket, objectKey: key, prefix }: { bucket: string; objectKey: string; prefix: string }) {
  const router = useRouter();
  const run = useAction();
  const [name, setName] = useState(baseName(key));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const copy = useCopySettings();
  const problem = !name ? "Enter a new object name." : name.includes("/") ? 'Object names can\'t contain "/".' : name === baseName(key) ? "Enter a different name." : null;

  return (
    <ContentLayout header={<Header variant="h1">Rename object</Header>}>
      <Form
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(folderHref(bucket, prefix))}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={!!problem || !!copy.error}
              onClick={async () => {
                setBusy(true);
                const done = await run(
                  () =>
                    api(`/api/s3/buckets/${bucket}/rename`, {
                      method: "POST",
                      body: JSON.stringify({ key, newName: name, mode: copy.mode, settings: copy.settings }),
                    }),
                  `Successfully renamed "${baseName(key)}" to "${name}".`,
                  { successPath: `/s3/buckets/${bucket}`, inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  await invalidate(`/api/s3/buckets/${bucket}/objects`);
                  router.push(folderHref(bucket, prefix));
                } else setError(done.error);
              }}
            >
              Save changes
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Alert type="info">
            Renaming copies the object to the new name and then deletes the original. In a versioned bucket, the original
            gets a delete marker.
          </Alert>
          <Container header={<Header variant="h2">Object name</Header>}>
            <SpaceBetween size="m">
              <Field label="Current object">{s3Uri(bucket, key)}</Field>
              <FormField label="New object name" errorText={name && problem !== "Enter a different name." ? problem : undefined}>
                <Input value={name} onChange={({ detail }) => setName(detail.value)} />
              </FormField>
            </SpaceBetween>
          </Container>
          {copy.form}
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
