"use client";

import { Suspense, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import DatePicker from "@cloudscape-design/components/date-picker";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import type { ObjectDetailsLite } from "@/components/s3-object";
import { api } from "@/lib/api";
import { baseName } from "@/lib/format";
import { objectHref, pathCrumbs } from "@/lib/s3";

export default function EditObjectLockPage() {
  return (
    <Suspense>
      <EditObjectLock />
    </Suspense>
  );
}

function EditObjectLock() {
  const { bucket } = useParams<{ bucket: string }>();
  const params = useSearchParams();
  const key = params.get("key") ?? "";
  const versionId = params.get("versionId") ?? undefined;
  const q = `key=${encodeURIComponent(key)}${versionId ? `&versionId=${encodeURIComponent(versionId)}` : ""}`;
  const { data } = useApi<ObjectDetailsLite>(`/api/s3/buckets/${bucket}/object?${q}`);
  useBreadcrumbs([...pathCrumbs(bucket, key), { text: baseName(key), href: objectHref(bucket, key, versionId) }, { text: "Edit Object Lock", href: "#" }]);
  if (!data) return <StatusIndicator type="loading">Loading object</StatusIndicator>;
  return <LockForm bucket={bucket} objectKey={key} versionId={versionId} q={q} object={data} />;
}

function LockForm(props: { bucket: string; objectKey: string; versionId?: string; q: string; object: ObjectDetailsLite }) {
  const router = useRouter();
  const run = useAction();
  const [legalHold, setLegalHold] = useState(props.object.legalHold);
  const [mode, setMode] = useState(props.object.retention?.mode ?? "off");
  const [until, setUntil] = useState(props.object.retention?.until?.slice(0, 10) ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const back = objectHref(props.bucket, props.objectKey, props.versionId);
  const url = `/api/s3/buckets/${props.bucket}/object?${props.q}`;
  const problem = mode !== "off" && (!until || new Date(until) <= new Date()) ? "Choose a retain until date in the future." : null;

  return (
    <ContentLayout header={<Header variant="h1">Edit Object Lock legal hold and retention</Header>}>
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
                  async () => {
                    if (legalHold !== props.object.legalHold) await api(url, { method: "PATCH", body: JSON.stringify({ legalHold }) });
                    await api(url, {
                      method: "PATCH",
                      body: JSON.stringify({ retention: mode === "off" ? null : { mode, until: new Date(`${until}T00:00:00Z`).toISOString() } }),
                    });
                  },
                  "Successfully edited Object Lock settings.",
                  { successPath: `/s3/buckets/${props.bucket}/object`, inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  await invalidate(`/api/s3/buckets/${props.bucket}/object`);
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
          <Container header={<Header variant="h2" description="A legal hold prevents an object version from being overwritten or deleted. It stays in effect until removed.">Legal hold</Header>}>
            <RadioGroup
              value={legalHold ? "on" : "off"}
              onChange={({ detail }) => setLegalHold(detail.value === "on")}
              items={[
                { value: "off", label: "Disable" },
                { value: "on", label: "Enable" },
              ]}
            />
          </Container>
          <Container header={<Header variant="h2" description="Retention prevents the object version from being overwritten or deleted until the date you choose.">Retention</Header>}>
            <SpaceBetween size="m">
              <RadioGroup
                value={mode}
                onChange={({ detail }) => setMode(detail.value)}
                items={[
                  { value: "off", label: "Disable" },
                  { value: "GOVERNANCE", label: "Governance mode", description: "Users with specific IAM permissions can overwrite or delete protected object versions during the retention period." },
                  { value: "COMPLIANCE", label: "Compliance mode", description: "No users can overwrite or delete protected object versions during the retention period." },
                ]}
              />
              {mode !== "off" && (
                <FormField label="Retain until date" errorText={problem}>
                  <DatePicker value={until} placeholder="YYYY/MM/DD" onChange={({ detail }) => setUntil(detail.value)} />
                </FormField>
              )}
            </SpaceBetween>
          </Container>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
