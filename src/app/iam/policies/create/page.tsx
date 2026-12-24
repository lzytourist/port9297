"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Textarea from "@cloudscape-design/components/textarea";
import Wizard from "@cloudscape-design/components/wizard";
import CodeBlock from "@/components/CodeBlock";
import { PolicyEditor, TagsEditor, WIZARD_STRINGS } from "@/components/iam";
import { invalidate } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { iamNameError, NEW_POLICY, policyDocumentError, tagsError, type TagPair } from "@/lib/iam";

export default function CreatePolicyPage() {
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "Policies", href: "/iam/policies" },
    { text: "Create policy", href: "/iam/policies/create" },
  ]);
  const router = useRouter();
  const run = useAction();
  const [step, setStep] = useState(0);
  const [document, setDocument] = useState(NEW_POLICY);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const documentError = policyDocumentError(document);
  const nameError = iamNameError(name, 128);
  const descriptionError = description.length > 1000 ? "Maximum 1000 characters." : null;

  return (
    <Wizard
      i18nStrings={{ ...WIZARD_STRINGS, submitButton: "Create policy" }}
      activeStepIndex={step}
      isLoadingNextStep={busy}
      onCancel={() => router.push("/iam/policies")}
      onNavigate={({ detail }) => {
        if (detail.requestedStepIndex > 0 && documentError) {
          setTouched(true);
          return;
        }
        setStep(detail.requestedStepIndex);
      }}
      onSubmit={async () => {
        setTouched(true);
        if (nameError || documentError || descriptionError || tagsError(tags)) return;
        setBusy(true);
        const done = await run(
          () =>
            api("/api/iam/policies", {
              method: "POST",
              body: JSON.stringify({ name, description: description || undefined, document, tags }),
            }),
          `Policy ${name} created.`,
          { successPath: "/iam/policies", inlineError: true },
        );
        setBusy(false);
        if (done.ok) {
          await invalidate("/api/iam/policies?scope=all");
          router.push("/iam/policies");
        } else setError(done.error);
      }}
      steps={[
        {
          title: "Specify permissions",
          description: "Add permissions by writing statements in JSON.",
          content: <PolicyEditor value={document} onChange={setDocument} error={touched ? documentError : null} />,
        },
        {
          title: "Review and create",
          description: "Review the permissions, specify details, and tags.",
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Policy details</Header>}>
                <SpaceBetween size="l">
                  <FormField
                    label="Policy name"
                    description="Enter a meaningful name to identify this policy."
                    constraintText="Maximum 128 characters. Use alphanumeric and '+=,.@-_' characters."
                    errorText={touched ? nameError : undefined}
                  >
                    <Input value={name} onChange={({ detail }) => setName(detail.value)} />
                  </FormField>
                  <FormField
                    label={
                      <>
                        Description - <i>optional</i>
                      </>
                    }
                    description="Add a short explanation for this policy."
                    constraintText="Maximum 1,000 characters."
                    errorText={descriptionError}
                  >
                    <Textarea value={description} rows={3} onChange={({ detail }) => setDescription(detail.value)} />
                  </FormField>
                </SpaceBetween>
              </Container>
              <Container
                header={
                  <Header variant="h2" description="The permissions in this policy document.">
                    Permissions defined in this policy
                  </Header>
                }
              >
                <CodeBlock label="Policy document" code={documentError ? document : JSON.stringify(JSON.parse(document), null, 4)} />
              </Container>
              <Container
                header={
                  <Header variant="h2" description="Tags are key-value pairs that you can add to AWS resources to help identify, organize, or search for resources.">
                    Add tags - <i>optional</i>
                  </Header>
                }
              >
                <TagsEditor tags={tags} onChange={setTags} />
              </Container>
              <ActionErrorAlert error={error} />
            </SpaceBetween>
          ),
        },
      ]}
    />
  );
}
