"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Wizard from "@cloudscape-design/components/wizard";
import { TagsEditor, WIZARD_STRINGS, type PolicyRow } from "@/components/iam";
import { PermissionsSummary } from "@/components/iam-pages";
import {
  BoundarySection,
  NO_PERMISSIONS,
  PasswordFields,
  permissionsBody,
  PermissionOptions,
  RetrievePassword,
  ReviewTable,
  usePermissionsSummary,
  type PasswordChoice,
  type PermissionChoices,
} from "@/components/iam-user";
import { invalidate } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { generatePassword, iamNameError, passwordError, tagsError, userHref, type TagPair } from "@/lib/iam";

export default function CreateUserPage() {
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "Users", href: "/iam/users" },
    { text: "Create user", href: "/iam/users/create" },
  ]);
  const router = useRouter();
  const run = useAction();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [consoleAccess, setConsoleAccess] = useState(false);
  const [password, setPassword] = useState<PasswordChoice>({ mode: "auto", custom: "", resetRequired: true });
  const [permissions, setPermissions] = useState<PermissionChoices>(NO_PERMISSIONS);
  const [useBoundary, setUseBoundary] = useState(false);
  const [boundary, setBoundary] = useState<PolicyRow[]>([]);
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [created, setCreated] = useState<{ user: string; password: string } | null>(null);
  // Generated once, so the password the review shows is the one that gets set.
  const generated = useMemo(() => generatePassword(), []);

  const detailsError =
    iamNameError(name) ?? (consoleAccess && password.mode === "custom" ? passwordError(password.custom, name) : null);
  const permissionsError =
    permissions.option === "copy" && permissions.copyFrom.length === 0
      ? "Choose a user to copy permissions from."
      : useBoundary && boundary.length === 0
        ? "Choose a policy for the permissions boundary."
        : null;
  const summary = usePermissionsSummary(permissions, useBoundary ? boundary[0] : undefined);

  if (created) {
    return (
      <ContentLayout header={<Header variant="h1">Retrieve password</Header>}>
        <SpaceBetween size="l">
          <RetrievePassword user={created.user} password={created.password} />
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => router.push(userHref(created.user))}>View user</Button>
              <Button variant="primary" onClick={() => router.push("/iam/users")}>
                Return to users list
              </Button>
            </SpaceBetween>
          </Box>
        </SpaceBetween>
      </ContentLayout>
    );
  }

  async function create() {
    setTouched(true);
    if (detailsError || permissionsError || tagsError(tags)) return;
    const pw = password.mode === "custom" ? password.custom : generated;
    setBusy(true);
    const done = await run(
      () =>
        api("/api/iam/users", {
          method: "POST",
          body: JSON.stringify({
            name,
            console: consoleAccess ? { password: pw, passwordResetRequired: password.resetRequired } : undefined,
            ...permissionsBody(permissions),
            permissionsBoundary: useBoundary ? boundary[0]?.arn : undefined,
            tags,
          }),
        }),
      `User ${name} created successfully.`,
      { successPath: consoleAccess ? "/iam/users/create" : "/iam/users", inlineError: true },
    );
    setBusy(false);
    if (!done.ok) {
      setError(done.error);
      return;
    }
    await invalidate("/api/iam/users");
    await invalidate("/api/iam/groups");
    if (consoleAccess) setCreated({ user: name, password: pw });
    else router.push("/iam/users");
  }

  return (
    <Wizard
      i18nStrings={{ ...WIZARD_STRINGS, submitButton: "Create user" }}
      activeStepIndex={step}
      isLoadingNextStep={busy}
      onCancel={() => router.push("/iam/users")}
      onNavigate={({ detail }) => {
        const to = detail.requestedStepIndex;
        if (to > 0 && detailsError) {
          setTouched(true);
          setStep(0);
          return;
        }
        if (to > 1 && permissionsError) {
          setTouched(true);
          setStep(1);
          return;
        }
        setStep(to);
      }}
      onSubmit={create}
      steps={[
        {
          title: "Specify user details",
          content: (
            <Container header={<Header variant="h2">User details</Header>}>
              <SpaceBetween size="l">
                <FormField
                  label="User name"
                  constraintText="The user name can have up to 64 characters. Valid characters: A-Z, a-z, 0-9, and + = , . @ _ - (hyphen)"
                  errorText={touched ? iamNameError(name) : undefined}
                >
                  <Input value={name} autoFocus onChange={({ detail }) => setName(detail.value)} />
                </FormField>
                <Checkbox
                  checked={consoleAccess}
                  onChange={({ detail }) => setConsoleAccess(detail.checked)}
                  description="Let the user sign in to the console with a password."
                >
                  Provide user access to the AWS Management Console - <i>optional</i>
                </Checkbox>
                {consoleAccess && <PasswordFields value={password} onChange={setPassword} user={name} touched={touched} />}
              </SpaceBetween>
            </Container>
          ),
        },
        {
          title: "Set permissions",
          description: "Add the user to an existing group or create a new one. Using groups is a best-practice way to manage user's permissions by job functions.",
          errorText: touched ? (permissionsError ?? undefined) : undefined,
          content: (
            <SpaceBetween size="l">
              <PermissionOptions value={permissions} onChange={setPermissions} />
              <BoundarySection kind="user" enabled={useBoundary} onEnabled={setUseBoundary} selected={boundary} onChange={setBoundary} />
            </SpaceBetween>
          ),
        },
        {
          title: "Review and create",
          description: "Review your choices. After you create the user, you can view and download the autogenerated password, if enabled.",
          content: (
            <SpaceBetween size="l">
              <Container
                header={
                  <Header variant="h2" actions={<Button onClick={() => setStep(0)}>Edit</Button>}>
                    User details
                  </Header>
                }
              >
                <ReviewTable
                  rows={[
                    { label: "User name", value: name },
                    {
                      label: "Console password type",
                      value: consoleAccess ? (password.mode === "auto" ? "Autogenerated" : "Custom password") : "None",
                    },
                    { label: "Require password reset", value: consoleAccess && password.resetRequired ? "Yes" : "No" },
                  ]}
                />
              </Container>
              <Container
                header={
                  <Header variant="h2" actions={<Button onClick={() => setStep(1)}>Edit</Button>}>
                    Permissions summary
                  </Header>
                }
              >
                <PermissionsSummary rows={summary} />
              </Container>
              <Container
                header={
                  <Header variant="h2" description="Tags are key-value pairs you can add to AWS resources to help identify, organize or search for resources.">
                    Tags - <i>optional</i>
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
