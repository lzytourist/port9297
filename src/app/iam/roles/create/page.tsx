"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Textarea from "@cloudscape-design/components/textarea";
import Tiles from "@cloudscape-design/components/tiles";
import Wizard from "@cloudscape-design/components/wizard";
import CodeBlock from "@/components/CodeBlock";
import { PoliciesTable, PolicyEditor, TagsEditor, WIZARD_STRINGS, type PolicyRow } from "@/components/iam";
import { PermissionsSummary } from "@/components/iam-pages";
import { BoundarySection } from "@/components/iam-user";
import { invalidate } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import {
  ACCOUNT_ID,
  accountTrustPolicy,
  iamNameError,
  NEW_TRUST_POLICY,
  policyDocumentError,
  ROLE_SERVICES,
  serviceTrustPolicy,
  tagsError,
  type TagPair,
} from "@/lib/iam";

type EntityType = "service" | "account" | "web" | "saml" | "custom";

const ENTITY_TYPES = [
  { value: "service", label: "AWS service", description: "Allow AWS services like EC2, Lambda, or others to perform actions in this account." },
  { value: "account", label: "AWS account", description: "Allow entities in other AWS accounts belonging to you or a 3rd party to perform actions in this account." },
  { value: "web", label: "Web identity", description: "Allows users federated by the specified external web identity provider to assume this role to perform actions in this account." },
  { value: "saml", label: "SAML 2.0 federation", description: "Allow users federated with SAML 2.0 from a corporate directory to perform actions in this account." },
  { value: "custom", label: "Custom trust policy", description: "Create a custom trust policy to enable others to perform actions in this account." },
];

export default function CreateRolePage() {
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "Roles", href: "/iam/roles" },
    { text: "Create role", href: "/iam/roles/create" },
  ]);
  const router = useRouter();
  const run = useAction();
  const [step, setStep] = useState(0);
  const [entity, setEntity] = useState<EntityType>("service");
  const [service, setService] = useState<string | null>(null);
  const [accountChoice, setAccountChoice] = useState<"this" | "another">("this");
  const [otherAccount, setOtherAccount] = useState("");
  const [requireExternalId, setRequireExternalId] = useState(false);
  const [externalId, setExternalId] = useState("");
  const [requireMfa, setRequireMfa] = useState(false);
  const [customTrust, setCustomTrust] = useState(NEW_TRUST_POLICY);
  const [policies, setPolicies] = useState<PolicyRow[]>([]);
  const [useBoundary, setUseBoundary] = useState(false);
  const [boundary, setBoundary] = useState<PolicyRow[]>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const trustText = (() => {
    if (entity === "custom") return customTrust;
    if (entity === "service") return service ? JSON.stringify(serviceTrustPolicy(service), null, 4) : "";
    if (entity === "account") {
      const account = accountChoice === "this" ? ACCOUNT_ID : otherAccount;
      return JSON.stringify(
        accountTrustPolicy(account, { externalId: requireExternalId ? externalId : undefined, requireMfa }),
        null,
        4,
      );
    }
    return "";
  })();

  const step1Error = (() => {
    if (entity === "service" && !service) return "Choose a service or use case.";
    if (entity === "account") {
      if (accountChoice === "another" && !/^\d{12}$/.test(otherAccount)) return "Enter a 12-digit account ID.";
      if (requireExternalId && !externalId) return "Enter an external ID.";
    }
    if (entity === "web" || entity === "saml") return "This account has no identity providers.";
    if (entity === "custom") return policyDocumentError(customTrust, { trust: true });
    return null;
  })();
  const step2Error = useBoundary && boundary.length === 0 ? "Choose a policy for the permissions boundary." : null;
  const nameError = iamNameError(name);
  const descriptionError = description.length > 1000 ? "Maximum 1000 characters." : null;

  const go = (to: number) => {
    if (to > 0 && step1Error) {
      setTouched(true);
      setStep(0);
    } else if (to > 1 && step2Error) {
      setTouched(true);
      setStep(1);
    } else setStep(to);
  };

  async function create() {
    setTouched(true);
    if (step1Error || step2Error || nameError || descriptionError || tagsError(tags)) return;
    setBusy(true);
    const done = await run(
      () =>
        api("/api/iam/roles", {
          method: "POST",
          body: JSON.stringify({
            name,
            description: description || undefined,
            trustPolicy: trustText,
            policyArns: policies.map((p) => p.arn),
            permissionsBoundary: useBoundary ? boundary[0]?.arn : undefined,
            tags,
          }),
        }),
      `Role ${name} created.`,
      { successPath: "/iam/roles", inlineError: true },
    );
    setBusy(false);
    if (done.ok) {
      await invalidate("/api/iam/roles");
      router.push("/iam/roles");
    } else setError(done.error);
  }

  const selectedService = ROLE_SERVICES.find((s) => s.value === service);
  const summary = [
    ...policies.map((p) => ({ name: p.name, type: p.type, usedAs: "Permissions policy" })),
    ...(useBoundary && boundary[0] ? [{ name: boundary[0].name, type: boundary[0].type, usedAs: "Permissions boundary" }] : []),
  ];

  return (
    <Wizard
      i18nStrings={{ ...WIZARD_STRINGS, submitButton: "Create role" }}
      activeStepIndex={step}
      isLoadingNextStep={busy}
      onCancel={() => router.push("/iam/roles")}
      onNavigate={({ detail }) => go(detail.requestedStepIndex)}
      onSubmit={create}
      steps={[
        {
          title: "Select trusted entity",
          errorText: touched && entity !== "custom" ? (step1Error ?? undefined) : undefined,
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Trusted entity type</Header>}>
                <Tiles value={entity} onChange={({ detail }) => setEntity(detail.value as EntityType)} columns={3} items={ENTITY_TYPES} />
              </Container>
              {entity === "service" && (
                <Container header={<Header variant="h2" description="Allow an AWS service like EC2, Lambda, or others to perform actions in this account.">Use case</Header>}>
                  <SpaceBetween size="m">
                    <FormField label="Service or use case">
                      <Select
                        selectedOption={selectedService ? { value: selectedService.value, label: selectedService.label } : null}
                        placeholder="Choose a service or use case"
                        filteringType="auto"
                        options={ROLE_SERVICES.map((s) => ({ value: s.value, label: s.label }))}
                        onChange={({ detail }) => setService(detail.selectedOption.value!)}
                      />
                    </FormField>
                    {selectedService && (
                      <RadioGroup
                        value={selectedService.value}
                        items={[{ value: selectedService.value, label: selectedService.useCase, description: selectedService.description }]}
                      />
                    )}
                  </SpaceBetween>
                </Container>
              )}
              {entity === "account" && (
                <Container header={<Header variant="h2">An AWS account</Header>}>
                  <SpaceBetween size="m">
                    <RadioGroup
                      value={accountChoice}
                      onChange={({ detail }) => setAccountChoice(detail.value as "this" | "another")}
                      items={[
                        { value: "this", label: `This account (${ACCOUNT_ID})` },
                        { value: "another", label: "Another AWS account" },
                      ]}
                    />
                    {accountChoice === "another" && (
                      <FormField label="Account ID" constraintText="Identifier of the account that can use this role.">
                        <Input value={otherAccount} onChange={({ detail }) => setOtherAccount(detail.value)} />
                      </FormField>
                    )}
                    <FormField label="Options">
                      <SpaceBetween size="xs">
                        <Checkbox checked={requireExternalId} onChange={({ detail }) => setRequireExternalId(detail.checked)}>
                          Require external ID (Best practice when a third party will assume this role)
                        </Checkbox>
                        {requireExternalId && (
                          <Input value={externalId} ariaLabel="External ID" onChange={({ detail }) => setExternalId(detail.value)} />
                        )}
                        <Checkbox checked={requireMfa} onChange={({ detail }) => setRequireMfa(detail.checked)}>
                          Require MFA
                        </Checkbox>
                      </SpaceBetween>
                    </FormField>
                  </SpaceBetween>
                </Container>
              )}
              {(entity === "web" || entity === "saml") && (
                <Alert type="info" header="No identity providers">
                  To use {entity === "web" ? "web identity" : "SAML 2.0"} federation you need an identity provider in this
                  account. AWS Emulator doesn&apos;t provide one, so choose another trusted entity type.
                </Alert>
              )}
              {entity === "custom" && (
                <PolicyEditor label="Custom trust policy" value={customTrust} onChange={setCustomTrust} error={touched ? step1Error : null} rows={16} />
              )}
            </SpaceBetween>
          ),
        },
        {
          title: "Add permissions",
          errorText: touched ? (step2Error ?? undefined) : undefined,
          content: (
            <SpaceBetween size="l">
              <PoliciesTable title="Permissions policies" selectionType="multi" selected={policies} onChange={setPolicies} />
              <BoundarySection kind="role" enabled={useBoundary} onEnabled={setUseBoundary} selected={boundary} onChange={setBoundary} />
            </SpaceBetween>
          ),
        },
        {
          title: "Name, review, and create",
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Role details</Header>}>
                <SpaceBetween size="l">
                  <FormField
                    label="Role name"
                    description="Enter a meaningful name to identify this role."
                    constraintText="Maximum 64 characters. Use alphanumeric and '+=,.@-_' characters."
                    errorText={touched ? nameError : undefined}
                  >
                    <Input value={name} onChange={({ detail }) => setName(detail.value)} />
                  </FormField>
                  <FormField
                    label="Description"
                    description="Add a short explanation for this role."
                    constraintText="Maximum 1000 characters."
                    errorText={descriptionError}
                  >
                    <Textarea value={description} rows={3} onChange={({ detail }) => setDescription(detail.value)} />
                  </FormField>
                </SpaceBetween>
              </Container>
              <Container
                header={
                  <Header variant="h2" actions={<Button onClick={() => setStep(0)}>Edit</Button>}>
                    Step 1: Select trusted entities
                  </Header>
                }
              >
                <CodeBlock label="Trust policy" code={trustText} />
              </Container>
              <Container
                header={
                  <Header variant="h2" actions={<Button onClick={() => setStep(1)}>Edit</Button>}>
                    Step 2: Add permissions
                  </Header>
                }
              >
                <PermissionsSummary rows={summary} />
              </Container>
              <Container header={<Header variant="h2">Step 3: Add tags - <i>optional</i></Header>}>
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
