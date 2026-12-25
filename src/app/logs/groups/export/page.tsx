"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import CodeBlock from "@/components/CodeBlock";
import { invalidate, useApi, useInstance } from "@/components/InstanceProvider";
import { groupCrumbs, rangeTimes, TimeRangePicker, type TimeRange } from "@/components/logs";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { exportBucketPolicy } from "@/lib/logs";

export default function ExportPage() {
  return (
    <Suspense>
      <Export />
    </Suspense>
  );
}

function Export() {
  const group = useSearchParams().get("name") ?? "";
  useBreadcrumbs(groupCrumbs(group, { text: "Export data to Amazon S3", href: "#" }));
  const router = useRouter();
  const run = useAction();
  const { region } = useInstance();
  const { data: buckets, isLoading } = useApi<{ buckets: { name: string }[] }>("/api/s3/buckets");
  const [range, setRange] = useState<TimeRange>({ type: "relative", amount: 1, unit: "day", key: "1d" });
  const [streamPrefix, setStreamPrefix] = useState("");
  const [bucket, setBucket] = useState("");
  const [prefix, setPrefix] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = !range ? "Choose the time range to export." : !bucket ? "Choose an S3 bucket." : null;
  return (
    <ContentLayout header={<Header variant="h1" description="Copy this log group's events to an S3 bucket in the same Region. An export can take a while; only one runs at a time.">Export data to Amazon S3</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.back()}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                const { start, end } = rangeTimes(range, Date.now());
                setBusy(true);
                const done = await run(
                  () => api("/api/logs/exports", { method: "POST", body: JSON.stringify({ group, from: start, to: end, streamPrefix, bucket, prefix }) }),
                  `The export of ${group} to ${bucket} has started.`,
                  { successPath: "/logs/exports", inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  await invalidate("/api/logs/exports");
                  router.push("/logs/exports");
                } else setError(done.error);
              }}
            >
              Export
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Define data export</Header>}>
            <SpaceBetween size="l">
              <FormField label="Log group">
                <Input value={group} readOnly />
              </FormField>
              <FormField label="From - To" description="The events to export, by their timestamps.">
                <TimeRangePicker value={range} onChange={setRange} allowClear={false} />
              </FormField>
              <ExpandableSection headerText="Advanced">
                <FormField label={<>Stream prefix - <i>optional</i></>} description="Export only the log streams whose names start with this.">
                  <Input value={streamPrefix} onChange={({ detail }) => setStreamPrefix(detail.value)} />
                </FormField>
              </ExpandableSection>
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2">Choose S3 bucket</Header>}>
            <SpaceBetween size="l">
              <FormField label="S3 bucket name">
                <Select
                  statusType={isLoading ? "loading" : "finished"}
                  placeholder="Choose a bucket"
                  empty="No buckets"
                  filteringType="auto"
                  selectedOption={bucket ? { value: bucket, label: bucket } : null}
                  options={(buckets?.buckets ?? []).map((b) => ({ value: b.name, label: b.name }))}
                  onChange={({ detail }) => setBucket(detail.selectedOption.value!)}
                />
              </FormField>
              <FormField label={<>S3 bucket prefix - <i>optional</i></>} description="The exported files go under this prefix.">
                <Input value={prefix} placeholder="exported-logs" onChange={({ detail }) => setPrefix(detail.value)} />
              </FormField>
              <Alert type="info" header="The bucket needs a policy that lets CloudWatch Logs write to it">
                <SpaceBetween size="s">
                  <span>Without it the export is refused (GetBucketAcl fails), as it is in AWS. Add this statement on the bucket&apos;s Permissions tab, under Bucket policy.</span>
                  <CodeBlock label="Bucket policy" code={exportBucketPolicy(bucket || "my-bucket", region)} />
                </SpaceBetween>
              </Alert>
            </SpaceBetween>
          </Container>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
