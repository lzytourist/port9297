"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { groupCrumbs } from "@/components/logs";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import RetentionSelect from "@/components/RetentionSelect";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { groupHref, LOG_CLASSES, logGroupNameError, tagsError, type LogClass } from "@/lib/logs";

function KmsKey({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data, isLoading } = useApi<{ keys: { id: string; arn: string; description?: string }[] }>("/api/dynamodb/resources?type=kms");
  const chosen = data?.keys.find((k) => k.arn === value);
  return (
    <FormField
      label={<>KMS key ARN - <i>optional</i></>}
      description="Encrypt the log group's data with your own AWS KMS key. The key policy must let CloudWatch Logs use it."
    >
      <SpaceBetween size="xs">
        <Select
          statusType={isLoading ? "loading" : "finished"}
          placeholder="Choose a customer managed key"
          empty="No customer managed keys"
          selectedOption={chosen ? { value: chosen.arn, label: chosen.id, description: chosen.description } : null}
          options={[{ value: "", label: "No key" }, ...(data?.keys ?? []).map((k) => ({ value: k.arn, label: k.id, description: k.description }))]}
          onChange={({ detail }) => onChange(detail.selectedOption.value ?? "")}
        />
        <Input value={value} placeholder="arn:aws:kms:us-east-1:000000000000:key/..." ariaLabel="KMS key ARN" onChange={({ detail }) => onChange(detail.value.trim())} />
      </SpaceBetween>
    </FormField>
  );
}

export default function CreateLogGroupPage() {
  useBreadcrumbs(groupCrumbs(undefined, { text: "Create log group", href: "#" }));
  const router = useRouter();
  const run = useAction();
  const [name, setName] = useState("");
  const [retention, setRetention] = useState(0);
  const [logClass, setLogClass] = useState<LogClass>("STANDARD");
  const [kmsKeyId, setKmsKeyId] = useState("");
  const [deletionProtection, setDeletionProtection] = useState(false);
  const [tags, setTags] = useState<{ key: string; value: string }[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = logGroupNameError(name) ?? tagsError(tags);
  return (
    <ContentLayout header={<Header variant="h1">Create log group</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push("/logs/groups")}>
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
                  () => api("/api/logs/groups", { method: "POST", body: JSON.stringify({ name, retentionDays: retention || null, logClass, kmsKeyId, deletionProtection, tags }) }),
                  `The log group ${name} was created.`,
                  { successPath: "/logs/groups/details", inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  await invalidate("/api/logs/groups");
                  router.push(groupHref(name));
                } else setError(done.error);
              }}
            >
              Create
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Log group details</Header>}>
            <SpaceBetween size="l">
              <FormField label="Log group name" constraintText="Up to 512 characters: letters, numbers, and . - _ / #">
                <Input value={name} placeholder="Enter a log group name" onChange={({ detail }) => setName(detail.value)} />
              </FormField>
              <FormField label="Retention setting">
                <RetentionSelect value={retention} onChange={setRetention} />
              </FormField>
              <FormField label="Log class" description="You can't change the log class after the log group is created.">
                <RadioGroup value={logClass} onChange={({ detail }) => setLogClass(detail.value as LogClass)} items={LOG_CLASSES} />
              </FormField>
              <KmsKey value={kmsKeyId} onChange={setKmsKeyId} />
              <FormField label="Deletion protection">
                <Checkbox checked={deletionProtection} onChange={({ detail }) => setDeletionProtection(detail.checked)} description="The log group can't be deleted while this is on.">
                  Enable deletion protection
                </Checkbox>
              </FormField>
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2" description="Tags are labels you assign to AWS resources. Each tag is a key and an optional value.">Tags</Header>}>
            <S3TagsEditor tags={tags} onChange={setTags} max={50} />
          </Container>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
