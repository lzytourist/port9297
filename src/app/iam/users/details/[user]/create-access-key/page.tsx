"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import Wizard from "@cloudscape-design/components/wizard";
import { Field, WIZARD_STRINGS } from "@/components/iam";
import { ACCESS_KEY_USE_CASES } from "@/components/iam-credentials";
import { usePrincipalBreadcrumbs } from "@/components/iam-pages";
import { invalidate } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { userHref } from "@/lib/iam";

interface CreatedKey {
  id: string;
  secret: string;
}

export default function CreateAccessKeyPage() {
  const { user } = useParams<{ user: string }>();
  const href = userHref(user);
  usePrincipalBreadcrumbs("user", user, { text: "Create access key", href: `${href}/create-access-key` });
  const router = useRouter();
  const run = useAction();
  const [step, setStep] = useState(0);
  const [useCase, setUseCase] = useState<string | null>(null);
  const [understood, setUnderstood] = useState(false);
  const [description, setDescription] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [created, setCreated] = useState<CreatedKey | null>(null);
  const [showSecret, setShowSecret] = useState(false);
  const step1Error = !useCase ? "Choose a use case." : !understood ? "Confirm that you understand the recommendation." : null;
  const descriptionError = description.length > 256 ? "The description can have up to 256 characters." : null;

  if (created) {
    const download = () => {
      const csv = `Access key ID,Secret access key\n${created.id},${created.secret}\n`;
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${user}_accessKeys.csv`;
      a.click();
      URL.revokeObjectURL(url);
    };
    return (
      <ContentLayout header={<Header variant="h1">Retrieve access keys</Header>}>
        <SpaceBetween size="l">
          <Alert type="warning">
            This is the only time that the secret access key can be viewed or downloaded. You cannot recover it later.
            However, you can create a new access key any time.
          </Alert>
          <Container header={<Header variant="h2">Access key</Header>}>
            <ColumnLayout columns={2} variant="text-grid">
              <Field label="Access key">
                <CopyToClipboard variant="inline" textToCopy={created.id} copySuccessText="Access key ID copied" copyErrorText="Couldn't copy" />
              </Field>
              <Field label="Secret access key">
                <SpaceBetween direction="horizontal" size="xs">
                  {showSecret ? (
                    <CopyToClipboard variant="inline" textToCopy={created.secret} copySuccessText="Secret access key copied" copyErrorText="Couldn't copy" />
                  ) : (
                    <code>{"*".repeat(16)}</code>
                  )}
                  <Button variant="inline-link" onClick={() => setShowSecret(!showSecret)}>
                    {showSecret ? "Hide" : "Show"}
                  </Button>
                </SpaceBetween>
              </Field>
            </ColumnLayout>
          </Container>
          <Container header={<Header variant="h2">Access key best practices</Header>}>
            <ul>
              <li>Never store your access key in plain text, in a code repository, or in code.</li>
              <li>Disable or delete access keys when no longer needed.</li>
              <li>Enable least-privilege permissions.</li>
              <li>Rotate access keys regularly.</li>
            </ul>
          </Container>
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="download" onClick={download}>
                Download .csv file
              </Button>
              <Button variant="primary" onClick={() => router.push(href)}>
                Done
              </Button>
            </SpaceBetween>
          </Box>
        </SpaceBetween>
      </ContentLayout>
    );
  }

  return (
    <Wizard
      i18nStrings={{ ...WIZARD_STRINGS, submitButton: "Create access key" }}
      activeStepIndex={step}
      isLoadingNextStep={busy}
      onCancel={() => router.push(href)}
      onNavigate={({ detail }) => {
        if (detail.requestedStepIndex > 0 && step1Error) {
          setTouched(true);
          return;
        }
        setStep(detail.requestedStepIndex);
      }}
      onSubmit={async () => {
        if (descriptionError) return;
        setBusy(true);
        const done = await run(
          () =>
            api<CreatedKey>(`/api/iam/users/${user}/access-keys`, {
              method: "POST",
              body: JSON.stringify({ description: description || undefined }),
            }),
          "Access key created.",
          { inlineError: true, successPath: `${href}/create-access-key` },
        );
        setBusy(false);
        if (!done.ok) {
          setError(done.error);
          return;
        }
        await invalidate(`/api/iam/users/${user}`);
        setCreated(done.value);
      }}
      steps={[
        {
          title: "Access key best practices & alternatives",
          description: "Avoid using long-term credentials like access keys to improve your security. Consider the following use cases and alternatives.",
          errorText: touched ? (step1Error ?? undefined) : undefined,
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Use case</Header>}>
                <Tiles value={useCase} onChange={({ detail }) => setUseCase(detail.value)} columns={1} items={ACCESS_KEY_USE_CASES} />
              </Container>
              {useCase && (
                <Container header={<Header variant="h2">Confirmation</Header>}>
                  <Checkbox checked={understood} onChange={({ detail }) => setUnderstood(detail.checked)}>
                    I understand the above recommendation and want to proceed to create an access key.
                  </Checkbox>
                </Container>
              )}
            </SpaceBetween>
          ),
        },
        {
          title: "Set description tag",
          isOptional: true,
          description: "The description for this access key will be attached to this user as a tag and shown alongside the access key.",
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Description tag value</Header>}>
                <FormField
                  description="Describe the purpose of this access key and where it will be used. A good description will help you rotate this access key confidently later."
                  constraintText="Maximum 256 characters. Allowed characters are letters, numbers, spaces representable in UTF-8, and: _ . : / = + - @"
                  errorText={descriptionError}
                >
                  <Input value={description} onChange={({ detail }) => setDescription(detail.value)} />
                </FormField>
              </Container>
              <ActionErrorAlert error={error} />
            </SpaceBetween>
          ),
        },
      ]}
    />
  );
}
