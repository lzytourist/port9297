"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Textarea from "@cloudscape-design/components/textarea";
import Tiles from "@cloudscape-design/components/tiles";
import Wizard from "@cloudscape-design/components/wizard";
import CodeBlock from "@/components/CodeBlock";
import CodeEditor from "@/components/CodeEditor";
import { WIZARD_STRINGS } from "@/components/iam";
import { useApi } from "@/components/InstanceProvider";
import { AccountsEditor, kmsCrumbs, PrincipalTable, refreshKeys } from "@/components/kms";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { Field, S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import {
  createStepError,
  defaultKeyForm,
  keyPolicyOf,
  keySpecsFor,
  keyTypeLabel,
  SPEC_DESCRIPTIONS,
  USAGE_DESCRIPTIONS,
  usageLabel,
  USAGES,
  type CreateKeyForm,
  type KeyType,
  type KeyUsage,
} from "@/lib/kms";

const principalNames = (arns: string[]) => (arns.length ? arns.map((a) => a.split("/").pop()).join(", ") : "-");

export default function CreateKeyPage() {
  useBreadcrumbs(kmsCrumbs({ text: "Create key", href: "/kms/create" }));
  const router = useRouter();
  const run = useAction();
  const identity = useApi<{ account: string }>("/api/whoami");
  const account = identity.data?.account ?? "000000000000";
  const [f, setF] = useState<CreateKeyForm>(defaultKeyForm);
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const stepError = (i: number) => (touched.includes(i) ? (createStepError(f, i) ?? undefined) : undefined);
  const go = (to: number) => {
    for (let i = 0; i < to; i++) {
      if (createStepError(f, i)) {
        setTouched([...touched, i]);
        setStep(i);
        return;
      }
    }
    setStep(to);
  };
  const setType = (type: KeyType) => {
    const usage = USAGES[type][0];
    setF({ ...f, type, usage, spec: keySpecsFor(type, usage)[0], policy: null });
  };
  const setUsage = (usage: KeyUsage) => setF({ ...f, usage, spec: keySpecsFor(f.type, usage)[0], policy: null });
  const policy = keyPolicyOf(f, account);
  const create = async () => {
    setTouched([0, 1, 2, 3, 4]);
    if (createStepError(f, 4)) return;
    setBusy(true);
    const alias = f.alias.replace(/^alias\//, "");
    const done = await run(
      () => api<{ keyId: string }>("/api/kms/keys", { method: "POST", body: JSON.stringify({ form: f, policy }) }),
      (r) => (f.origin === "EXTERNAL" ? `Created the key ${alias} (${r.keyId}). Next, import its key material.` : `Your customer managed key was created with alias ${alias} and key ID ${r.keyId}.`),
      { inlineError: true, successPath: f.origin === "EXTERNAL" ? "/kms/import" : "/kms/keys" },
    );
    setBusy(false);
    if (done.ok) {
      await refreshKeys();
      router.push(f.origin === "EXTERNAL" ? `/kms/import?id=${encodeURIComponent(done.value.keyId)}` : "/kms/keys");
    } else setError(done.error);
  };
  const specs = keySpecsFor(f.type, f.usage);
  return (
    <Wizard
      i18nStrings={{ ...WIZARD_STRINGS, submitButton: "Finish" }}
      activeStepIndex={step}
      isLoadingNextStep={busy}
      onCancel={() => router.push("/kms/keys")}
      onNavigate={({ detail }) => go(detail.requestedStepIndex)}
      onSubmit={create}
      steps={[
        {
          title: "Configure key",
          errorText: stepError(0),
          content: (
            <Container header={<Header variant="h2">Configure key</Header>}>
              <SpaceBetween size="l">
                <FormField label="Key type">
                  <Tiles
                    value={f.type}
                    columns={2}
                    onChange={({ detail }) => setType(detail.value as KeyType)}
                    items={[
                      { value: "symmetric", label: "Symmetric", description: "One key that never leaves KMS, for encryption or for HMAC." },
                      { value: "asymmetric", label: "Asymmetric", description: "A public and private key pair, for encryption, signing or key agreement." },
                    ]}
                  />
                </FormField>
                <FormField label="Key usage">
                  <RadioGroup
                    value={f.usage}
                    onChange={({ detail }) => setUsage(detail.value as KeyUsage)}
                    items={USAGES[f.type].map((u) => ({ value: u, label: usageLabel(u), description: USAGE_DESCRIPTIONS[f.type][u] }))}
                  />
                </FormField>
                {(f.type === "asymmetric" || f.usage === "GENERATE_VERIFY_MAC") && (
                  <FormField label="Key spec">
                    <RadioGroup value={f.spec} onChange={({ detail }) => setF({ ...f, spec: detail.value, policy: null })} items={specs.map((s) => ({ value: s, label: s, description: SPEC_DESCRIPTIONS[s] }))} />
                  </FormField>
                )}
                <ExpandableSection headerText="Advanced options" defaultExpanded={f.origin !== "AWS_KMS" || f.multiRegion}>
                  <SpaceBetween size="l">
                    <FormField label="Key material origin">
                      <RadioGroup
                        value={f.origin}
                        onChange={({ detail }) => setF({ ...f, origin: detail.value as CreateKeyForm["origin"], policy: null })}
                        items={[
                          { value: "AWS_KMS", label: "KMS - recommended", description: "KMS generates the key material." },
                          { value: "EXTERNAL", label: "External (Import key material)", description: "You import key material that you generate and keep a copy of." },
                        ]}
                      />
                    </FormField>
                    {f.origin === "EXTERNAL" && (
                      <Checkbox checked={f.understandImport} onChange={({ detail }) => setF({ ...f, understandImport: detail.checked })}>
                        I understand the security and durability implications of using an imported key.
                      </Checkbox>
                    )}
                    <FormField label="Regionality">
                      <RadioGroup
                        value={f.multiRegion ? "multi" : "single"}
                        onChange={({ detail }) => setF({ ...f, multiRegion: detail.value === "multi", policy: null })}
                        items={[
                          { value: "single", label: "Single-Region key", description: "The key can't be replicated to other Regions." },
                          { value: "multi", label: "Multi-Region key", description: "A primary key you can replicate to other Regions, with the same key material." },
                        ]}
                      />
                    </FormField>
                  </SpaceBetween>
                </ExpandableSection>
              </SpaceBetween>
            </Container>
          ),
        },
        {
          title: "Add labels",
          errorText: stepError(1),
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Alias</Header>}>
                <FormField label="Alias" description="A display name for the key. You can use it in place of the key ID in your code." constraintText="Letters, numbers, slashes (/), underscores (_) and dashes (-). Can't begin with aws/.">
                  <Input value={f.alias} placeholder="Enter alias" onChange={({ detail }) => setF({ ...f, alias: detail.value })} />
                </FormField>
              </Container>
              <Container header={<Header variant="h2">Description - optional</Header>}>
                <FormField label="Description" description="What the key is for. Don't include confidential information.">
                  <Textarea value={f.description} rows={3} placeholder="Description of the key" onChange={({ detail }) => setF({ ...f, description: detail.value })} />
                </FormField>
              </Container>
              <Container header={<Header variant="h2">Tags - optional</Header>}>
                <S3TagsEditor tags={f.tags} onChange={(tags) => setF({ ...f, tags })} max={50} />
              </Container>
            </SpaceBetween>
          ),
        },
        {
          title: "Define key administrative permissions",
          isOptional: true,
          errorText: stepError(2),
          content: (
            <SpaceBetween size="l">
              <PrincipalTable
                title="Key administrators"
                description="IAM users and roles that can manage the key through KMS. They can't use it for cryptographic operations unless they're key users too."
                selected={f.admins}
                onChange={(admins) => setF({ ...f, admins, policy: null })}
              />
              <Container header={<Header variant="h2">Key deletion</Header>}>
                <Checkbox checked={f.allowAdminsDelete} onChange={({ detail }) => setF({ ...f, allowAdminsDelete: detail.checked, policy: null })}>
                  Allow key administrators to delete this key.
                </Checkbox>
              </Container>
            </SpaceBetween>
          ),
        },
        {
          title: "Define key usage permissions",
          isOptional: true,
          errorText: stepError(3),
          content: (
            <SpaceBetween size="l">
              <PrincipalTable
                title="Key users"
                description={`IAM users and roles that can use the key in cryptographic operations (${usageLabel(f.usage).toLowerCase()}), and with AWS services that use it.`}
                selected={f.users}
                onChange={(users) => setF({ ...f, users, policy: null })}
              />
              <Container header={<Header variant="h2" description="Administrators in these accounts decide who in them can use the key.">Other AWS accounts</Header>}>
                <AccountsEditor accounts={f.accounts} onChange={(accounts) => setF({ ...f, accounts, policy: null })} />
              </Container>
            </SpaceBetween>
          ),
        },
        {
          title: "Review",
          errorText: stepError(4),
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2" actions={<Button onClick={() => setStep(0)}>Edit</Button>}>Key configuration</Header>}>
                <ColumnLayout columns={3} variant="text-grid">
                  <Field label="Key type">{keyTypeLabel(f.spec)}</Field>
                  <Field label="Key spec">{f.spec}</Field>
                  <Field label="Key usage">{usageLabel(f.usage)}</Field>
                  <Field label="Origin">{f.origin === "EXTERNAL" ? "External" : "AWS KMS"}</Field>
                  <Field label="Regionality">{f.multiRegion ? "Multi-Region key" : "Single-Region key"}</Field>
                </ColumnLayout>
              </Container>
              <Container header={<Header variant="h2" actions={<Button onClick={() => setStep(1)}>Edit</Button>}>Alias and description</Header>}>
                <ColumnLayout columns={2} variant="text-grid">
                  <Field label="Alias">{f.alias.replace(/^alias\//, "")}</Field>
                  <Field label="Description">{f.description || "-"}</Field>
                </ColumnLayout>
              </Container>
              <Container header={<Header variant="h2" actions={<Button onClick={() => setStep(1)}>Edit</Button>}>Tags</Header>}>
                <Box>{f.tags.length ? f.tags.map((t) => `${t.key}${t.value ? ` = ${t.value}` : ""}`).join(", ") : "No tags"}</Box>
              </Container>
              <Container header={<Header variant="h2">Key permissions</Header>}>
                <ColumnLayout columns={3} variant="text-grid">
                  <Field label="Key administrators">{principalNames(f.admins)}</Field>
                  <Field label="Key users">{principalNames(f.users)}</Field>
                  <Field label="Other AWS accounts">{f.accounts.join(", ") || "-"}</Field>
                </ColumnLayout>
              </Container>
              <Container
                header={
                  <Header
                    variant="h2"
                    description="Built from the permissions you chose. Changing them on earlier steps replaces your edits."
                    actions={f.policy === null ? <Button onClick={() => setF({ ...f, policy })}>Edit</Button> : <Button onClick={() => setF({ ...f, policy: null })}>Discard changes</Button>}
                  >
                    Key policy
                  </Header>
                }
              >
                {f.policy === null ? <CodeBlock label="Key policy" code={policy} /> : <CodeEditor ariaLabel="Key policy" value={f.policy} onChange={(p) => setF({ ...f, policy: p })} rows={24} />}
              </Container>
              {f.origin === "EXTERNAL" && <Alert type="info">The key is created without key material (Pending import). Next, you download a wrapping key and import token, and import your key material.</Alert>}
              <ActionErrorAlert error={error} />
            </SpaceBetween>
          ),
        },
      ]}
    />
  );
}
