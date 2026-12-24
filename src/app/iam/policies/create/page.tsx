"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Textarea from "@cloudscape-design/components/textarea";
import CodeEditor from "@/components/CodeEditor";
import { policyHref } from "@/components/iam";
import { invalidate } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { iamNameError, policyDocumentError, SAMPLE_POLICY } from "@/lib/iam";

export default function CreatePolicyPage() {
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "Policies", href: "/iam/policies" },
    { text: "Create policy", href: "/iam/policies/create" },
  ]);
  const router = useRouter();
  const run = useAction();
  const [document, setDocument] = useState(SAMPLE_POLICY);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const errors = {
    document: policyDocumentError(document),
    name: iamNameError(name, 128),
    description: description.length > 1000 ? "At most 1000 characters." : null,
  };

  async function create() {
    setTouched(true);
    if (Object.values(errors).some(Boolean)) return;
    setBusy(true);
    const done = await run(
      () =>
        api<{ arn: string }>("/api/iam/policies", {
          method: "POST",
          body: JSON.stringify({ name, description, document }),
        }),
      `Created policy "${name}".`,
      { successPath: "/iam/policies/details" },
    );
    setBusy(false);
    if (done.ok) {
      await invalidate("/api/iam/policies");
      router.push(policyHref(done.value.arn));
    }
  }

  return (
    <ContentLayout
      header={
        <Header variant="h1" description="Each statement allows or denies actions (like s3:GetObject) on resources (by ARN).">
          Create policy
        </Header>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button formAction="none" variant="link" onClick={() => router.push("/iam/policies")}>
                Cancel
              </Button>
              <Button variant="primary" loading={busy}>
                Create policy
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Policy editor</Header>}>
              <FormField label="Policy document (JSON)" stretch errorText={touched ? errors.document : undefined}>
                <CodeEditor ariaLabel="Policy JSON" value={document} onChange={setDocument} rows={18} />
              </FormField>
            </Container>
            <Container header={<Header variant="h2">Policy details</Header>}>
              <SpaceBetween size="l">
                <FormField
                  label="Policy name"
                  constraintText="Up to 128 characters: letters, numbers and + = , . @ _ -"
                  errorText={touched ? errors.name : undefined}
                >
                  <Input value={name} onChange={({ detail }) => setName(detail.value)} />
                </FormField>
                <FormField label={<>Description <i>- optional</i></>} errorText={errors.description}>
                  <Textarea value={description} rows={2} onChange={({ detail }) => setDescription(detail.value)} />
                </FormField>
              </SpaceBetween>
            </Container>
          </SpaceBetween>
        </Form>
      </form>
    </ContentLayout>
  );
}
