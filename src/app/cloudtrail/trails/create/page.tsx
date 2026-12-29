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
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { ctCrumbs, refreshCloudTrail, trailHref } from "@/components/cloudtrail";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { READ_WRITE_TYPES, trailFormError, type ReadWriteType, type TagPair } from "@/lib/cloudtrail";

export default function CreateTrailPage() {
  useBreadcrumbs(
    ctCrumbs(
      { text: "Trails", href: "/cloudtrail/trails" },
      { text: "Create trail", href: "/cloudtrail/trails/create" },
    ),
  );
  const router = useRouter();
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const { data: opts } = useApi<{ buckets: { name: string }[] }>("/api/cloudtrail/trails?options=1");

  const [name, setName] = useState("");
  const [bucketMode, setBucketMode] = useState<"new" | "existing">("new");
  const [newBucket, setNewBucket] = useState("cloudtrail-audit-logs");
  const [existingBucket, setExistingBucket] = useState("");
  const [prefix, setPrefix] = useState("");
  const [multiRegion, setMultiRegion] = useState(true);
  const [globalEvents, setGlobalEvents] = useState(true);
  const [logValidation, setLogValidation] = useState(true);
  const [readWriteType, setReadWriteType] = useState<ReadWriteType>("All");
  const [startLogging, setStartLogging] = useState(true);
  const [tags, setTags] = useState<TagPair[]>([]);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const s3BucketName = bucketMode === "new" ? newBucket.trim() : existingBucket.trim();
    const problem = trailFormError({ name, s3BucketName });
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setBusy(true);
    const res = await run(
      () =>
        api<{ name: string }>("/api/cloudtrail/trails", {
          method: "POST",
          body: JSON.stringify({
            name: name.trim(),
            s3BucketName,
            createBucket: bucketMode === "new",
            s3KeyPrefix: prefix.trim() || undefined,
            isMultiRegionTrail: multiRegion,
            includeGlobalServiceEvents: globalEvents,
            enableLogFileValidation: logValidation,
            readWriteType,
            startLogging,
            tags: tags.filter((t) => t.key.trim()),
          }),
        }),
      (tr) => `Created trail ${tr.name}.`,
    );
    setBusy(false);
    if (res.ok) {
      refreshCloudTrail();
      router.push(trailHref(res.value.name));
    }
  };

  return (
    <Form
      header={
        <Header
          variant="h1"
          description="Create a CloudTrail trail that automatically applies the required S3 bucket policy and delivers compressed .json.gz management event logs."
        >
          Create trail
        </Header>
      }
      errorText={error}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/cloudtrail/trails")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            Create trail
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Trail attributes</Header>}>
          <SpaceBetween size="m">
            <FormField label="Trail name">
              <Input value={name} onChange={({ detail }) => setName(detail.value)} placeholder="organization-audit-trail" />
            </FormField>

            <FormField label="Storage location (S3 bucket)">
              <RadioGroup
                value={bucketMode}
                onChange={({ detail }) => setBucketMode(detail.value as "new" | "existing")}
                items={[
                  { value: "new", label: "Create new S3 bucket", description: "Creates the bucket and applies the CloudTrail delivery bucket policy automatically." },
                  { value: "existing", label: "Use existing S3 bucket", description: "Merges CloudTrail S3 delivery permissions into the selected bucket's policy." },
                ]}
              />
            </FormField>

            {bucketMode === "new" ? (
              <FormField label="New S3 bucket name">
                <Input value={newBucket} onChange={({ detail }) => setNewBucket(detail.value)} />
              </FormField>
            ) : (
              <FormField label="Existing S3 bucket">
                <Select
                  selectedOption={existingBucket ? { label: existingBucket, value: existingBucket } : null}
                  onChange={({ detail }) => setExistingBucket(detail.selectedOption.value ?? "")}
                  options={(opts?.buckets ?? []).map((b) => ({ label: b.name, value: b.name }))}
                  placeholder="Select an S3 bucket"
                  empty="No buckets found."
                />
              </FormField>
            )}

            <FormField label="Log file S3 prefix - optional">
              <Input value={prefix} onChange={({ detail }) => setPrefix(detail.value)} placeholder="audit" />
            </FormField>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Events &amp; logging options</Header>}>
          <SpaceBetween size="m">
            <FormField label="Management event read/write filter">
              <Select
                selectedOption={{ label: readWriteType, value: readWriteType }}
                onChange={({ detail }) => setReadWriteType((detail.selectedOption.value as ReadWriteType) ?? "All")}
                options={READ_WRITE_TYPES.map((t) => ({ label: t, value: t }))}
              />
            </FormField>
            <Checkbox checked={multiRegion} onChange={({ detail }) => setMultiRegion(detail.checked)}>
              Multi-region trail
            </Checkbox>
            <Checkbox checked={globalEvents} onChange={({ detail }) => setGlobalEvents(detail.checked)}>
              Include global service events (IAM, STS, CloudFront)
            </Checkbox>
            <Checkbox checked={logValidation} onChange={({ detail }) => setLogValidation(detail.checked)}>
              Enable log file validation
            </Checkbox>
            <Checkbox checked={startLogging} onChange={({ detail }) => setStartLogging(detail.checked)}>
              Start logging immediately after creation
            </Checkbox>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Tags - optional</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
