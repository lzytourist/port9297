"use client";

import { useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ContentLayout from "@cloudscape-design/components/content-layout";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { baseName, formatDate } from "@/lib/format";
import { objectHref, pathCrumbs, type MetadataEntry, type TagPair } from "@/lib/s3";

/** "Share with a presigned URL": a time interval of up to 12 hours, then the URL to copy. */
export function PresignModal(props: { bucket: string; objectKey: string; versionId?: string; onDismiss: () => void }) {
  const run = useAction();
  const [unit, setUnit] = useState<"Minutes" | "Hours">("Minutes");
  const [amount, setAmount] = useState("15");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [result, setResult] = useState<{ url: string; expiresAt: string } | null>(null);
  const n = Number(amount);
  const seconds = unit === "Minutes" ? n * 60 : n * 3600;
  const problem =
    !Number.isInteger(n) || n < 1
      ? "Enter a whole number of 1 or more."
      : seconds > 43200
        ? "The URL can be valid for at most 12 hours."
        : null;

  return (
    <Modal
      visible
      header="Share with a presigned URL"
      onDismiss={props.onDismiss}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={props.onDismiss}>
              {result ? "Close" : "Cancel"}
            </Button>
            {!result && (
              <Button
                variant="primary"
                loading={busy}
                disabled={!!problem}
                onClick={async () => {
                  setBusy(true);
                  const done = await run(
                    () =>
                      api<{ url: string; expiresAt: string }>(
                        `/api/s3/buckets/${props.bucket}/object/presign?key=${encodeURIComponent(props.objectKey)}`,
                        { method: "POST", body: JSON.stringify({ seconds, versionId: props.versionId }) },
                      ),
                    undefined,
                    { inlineError: true },
                  );
                  setBusy(false);
                  if (done.ok) setResult(done.value);
                  else setError(done.error);
                }}
              >
                Create presigned URL
              </Button>
            )}
          </SpaceBetween>
        </Box>
      }
    >
      {result ? (
        <SpaceBetween size="m">
          <Alert type="success">The presigned URL was created and is valid until {formatDate(result.expiresAt)}.</Alert>
          <FormField label="Presigned URL">
            <CopyToClipboard variant="inline" textToCopy={result.url} copySuccessText="Presigned URL copied" copyErrorText="Couldn't copy" />
          </FormField>
          <Box variant="small" color="text-body-secondary">
            Anyone with the URL can download the object until it expires. The URL points at AWS Emulator, whose HTTPS
            certificate your browser doesn&apos;t trust, so tools such as curl need the emulator&apos;s CA file.
          </Box>
        </SpaceBetween>
      ) : (
        <SpaceBetween size="m">
          <Box>
            Anyone with the presigned URL can download <b>{props.objectKey.split("/").pop()}</b> until it expires. The URL
            can be valid for up to 12 hours.
          </Box>
          <FormField label="Time interval until the presigned URL expires" errorText={problem}>
            <SpaceBetween direction="horizontal" size="xs">
              <Input type="number" value={amount} ariaLabel="Number" onChange={({ detail }) => setAmount(detail.value)} />
              <Select
                selectedOption={{ value: unit, label: unit }}
                options={[
                  { value: "Minutes", label: "Minutes" },
                  { value: "Hours", label: "Hours" },
                ]}
                onChange={({ detail }) => setUnit(detail.selectedOption.value as "Minutes" | "Hours")}
              />
            </SpaceBetween>
          </FormField>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      )}
    </Modal>
  );
}

/** An object's "Edit ..." page: loads the object, shows a form, saves with PATCH and returns. */
export function ObjectEditPage<T>(props: {
  title: string;
  description?: string;
  /** Builds the initial form value from the object. */
  initial: (o: ObjectDetailsLite) => T;
  render: (value: T, setValue: (v: T) => void, o: ObjectDetailsLite) => React.ReactNode;
  body: (value: T) => unknown;
  error?: (value: T) => string | null;
  success: string;
  notice?: React.ReactNode;
}) {
  const { bucket } = useParams<{ bucket: string }>();
  const params = useSearchParams();
  const key = params.get("key") ?? "";
  const versionId = params.get("versionId") ?? undefined;
  const q = `key=${encodeURIComponent(key)}${versionId ? `&versionId=${encodeURIComponent(versionId)}` : ""}`;
  const { data, error } = useApi<ObjectDetailsLite>(`/api/s3/buckets/${bucket}/object?${q}`);
  useBreadcrumbs([
    ...pathCrumbs(bucket, key),
    { text: baseName(key), href: objectHref(bucket, key, versionId) },
    { text: props.title, href: "#" },
  ]);
  if (!data) return <StatusIndicator type={error ? "error" : "loading"}>{error?.message ?? "Loading object"}</StatusIndicator>;
  return <EditForm {...props} object={data} bucket={bucket} objectKey={key} versionId={versionId} q={q} />;
}

function EditForm<T>(
  props: Parameters<typeof ObjectEditPage<T>>[0] & { object: ObjectDetailsLite; bucket: string; objectKey: string; versionId?: string; q: string },
) {
  const router = useRouter();
  const run = useAction();
  const [value, setValue] = useState<T>(() => props.initial(props.object));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const back = objectHref(props.bucket, props.objectKey, props.versionId);
  const problem = props.error?.(value) ?? null;
  return (
    <ContentLayout header={<Header variant="h1" description={props.description}>{props.title}</Header>}>
      <Form
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(back)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={!!problem}
              onClick={async () => {
                setBusy(true);
                const done = await run(
                  () => api(`/api/s3/buckets/${props.bucket}/object?${props.q}`, { method: "PATCH", body: JSON.stringify(props.body(value)) }),
                  props.success,
                  { successPath: `/s3/buckets/${props.bucket}/object`, inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  await invalidate(`/api/s3/buckets/${props.bucket}/object`);
                  await invalidate(`/api/s3/buckets/${props.bucket}/objects`);
                  router.push(back);
                } else setError(done.error);
              }}
            >
              Save changes
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          {props.notice}
          {props.render(value, setValue, props.object)}
          {problem && <StatusIndicator type="error">{problem}</StatusIndicator>}
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}

export interface ObjectDetailsLite {
  key: string;
  storageClass: string;
  encryption: { type?: string; kmsKeyId?: string; bucketKey: boolean };
  metadata: MetadataEntry[];
  tags: TagPair[];
  retention: { mode?: string; until?: string } | null;
  legalHold: boolean;
}

/** Editing storage class, encryption or metadata copies the object onto itself, as the console warns. */
export function CopyNotice() {
  return (
    <Alert type="info">
      This action creates a copy of the object with updated settings and the last-modified date. In a versioned bucket the
      copy is a new version; otherwise it replaces the object.
    </Alert>
  );
}
