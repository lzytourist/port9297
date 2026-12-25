"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Multiselect from "@cloudscape-design/components/multiselect";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Textarea from "@cloudscape-design/components/textarea";
import Wizard from "@cloudscape-design/components/wizard";
import CodeBlock from "@/components/CodeBlock";
import CodeEditor from "@/components/CodeEditor";
import { WIZARD_STRINGS } from "@/components/iam";
import { useApi, useInstance } from "@/components/InstanceProvider";
import { AccountsEditor, keyPath, kmsCrumbs, PrincipalTable, refreshKeys } from "@/components/kms";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { Field, S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { REGIONS, regionName } from "@/lib/regions";
import { accountsError, aliasError, buildKeyPolicy, descriptionError, keyHref, keyName, parseKeyPolicy, policyError, tagsError, type KeyDetails, type PolicyPermissions, type Tag } from "@/lib/kms";

export default function ReplicatePage() {
  return (
    <Suspense>
      <Replicate />
    </Suspense>
  );
}

function Replicate() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const { data: k, error } = useApi<KeyDetails>(id ? keyPath(id) : null);
  useBreadcrumbs(kmsCrumbs(k ? { text: keyName(k), href: keyHref(id) } : undefined).concat({ text: "Create new replica keys", href: `/kms/replicate?id=${id}` }));
  if (error) return <Alert type="error" header="Couldn't load the key">{error.message}</Alert>;
  if (!k) return <StatusIndicator type="loading">Loading key</StatusIndicator>;
  return <ReplicateWizard k={k} />;
}

interface ReplicaForm extends PolicyPermissions {
  regions: string[];
  alias: string;
  description: string;
  tags: Tag[];
  policy: string | null;
}

function ReplicateWizard({ k }: { k: KeyDetails }) {
  const router = useRouter();
  const run = useAction();
  const { region } = useInstance();
  // The primary's permissions carry over when its policy is one the console wrote; otherwise its policy does.
  const perms = parseKeyPolicy(k.policy, k.account);
  const [f, setF] = useState<ReplicaForm>(() => ({
    regions: [],
    alias: k.aliases[0]?.replace(/^alias\//, "") ?? "",
    description: k.description,
    tags: k.tags,
    ...(perms ?? { admins: [], allowAdminsDelete: true, users: [], accounts: [] }),
    policy: perms ? null : k.policy,
  }));
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const policy = f.policy ?? buildKeyPolicy({ account: k.account, usage: k.keyUsage, spec: k.keySpec, origin: k.origin, multiRegion: true }, f);
  const taken = new Set([region, ...k.replicas.map((r) => r.region)]);
  const options = REGIONS.map((r) => ({ value: r.id, label: r.name, description: r.id, disabled: taken.has(r.id) }));
  const stepProblem = (i: number): string | null => {
    if (i === 0) return (f.regions.length ? null : "Choose at least one Region.") ?? aliasError(f.alias) ?? descriptionError(f.description) ?? tagsError(f.tags);
    if (i === 2) return accountsError(f.accounts);
    if (i === 3 && f.policy !== null) return policyError(f.policy);
    return null;
  };
  const stepError = (i: number) => (touched.includes(i) ? (stepProblem(i) ?? undefined) : undefined);
  const go = (to: number) => {
    for (let i = 0; i < to; i++) {
      if (stepProblem(i)) {
        setTouched([...touched, i]);
        setStep(i);
        return;
      }
    }
    setStep(to);
  };
  const set = (patch: Partial<ReplicaForm>, keepPolicy = true) => setF({ ...f, ...patch, ...(keepPolicy ? {} : { policy: null }) });
  const finish = async () => {
    setTouched([0, 1, 2, 3]);
    if ([0, 1, 2, 3].some((i) => stepProblem(i))) return;
    setBusy(true);
    const r = await run(
      () => api(keyPath(k.id, "replicas"), { method: "POST", body: JSON.stringify({ regions: f.regions, alias: f.alias, description: f.description, tags: f.tags, policy }) }),
      `Creating replica keys in ${f.regions.join(", ")}.`,
      { successPath: keyHref(k.id, "regionality"), inlineError: true },
    );
    setBusy(false);
    if (r.ok) {
      await refreshKeys();
      router.push(keyHref(k.id, "regionality"));
    } else setFailure(r.error);
  };
  return (
    <Wizard
      i18nStrings={{ ...WIZARD_STRINGS, submitButton: "Finish" }}
      activeStepIndex={step}
      isLoadingNextStep={busy}
      onCancel={() => router.push(keyHref(k.id, "regionality"))}
      onNavigate={({ detail }) => go(detail.requestedStepIndex)}
      onSubmit={finish}
      steps={[
        {
          title: "Choose Regions and add labels",
          description: "Replica keys share the primary key's key ID, key spec, key usage, origin and key material.",
          errorText: stepError(0),
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Regions</Header>}>
                <FormField label="AWS Regions" description="Regions that already have this key can't be chosen.">
                  <Multiselect
                    selectedOptions={options.filter((o) => f.regions.includes(o.value))}
                    options={options}
                    filteringType="auto"
                    placeholder="Choose Regions"
                    onChange={({ detail }) => set({ regions: detail.selectedOptions.map((o) => o.value!) })}
                  />
                </FormField>
              </Container>
              <Container header={<Header variant="h2">Alias and description</Header>}>
                <SpaceBetween size="l">
                  <FormField label="Alias" description="Created in each Region you chose." constraintText="Letters, numbers, slashes (/), underscores (_) and dashes (-). Can't begin with aws/.">
                    <Input value={f.alias} onChange={({ detail }) => set({ alias: detail.value })} />
                  </FormField>
                  <FormField label="Description - optional">
                    <Textarea value={f.description} rows={2} onChange={({ detail }) => set({ description: detail.value })} />
                  </FormField>
                </SpaceBetween>
              </Container>
              <Container header={<Header variant="h2">Tags - optional</Header>}>
                <S3TagsEditor tags={f.tags} onChange={(tags) => set({ tags })} max={50} />
              </Container>
            </SpaceBetween>
          ),
        },
        {
          title: "Define key administrative permissions",
          isOptional: true,
          content: (
            <SpaceBetween size="l">
              {!perms && <Alert type="info">The primary key&apos;s policy isn&apos;t one the console wrote, so the replicas get a copy of it. Edit it on the Review step.</Alert>}
              <PrincipalTable title="Key administrators" description="IAM users and roles that can manage the replica keys." selected={f.admins} onChange={(admins) => set({ admins }, false)} />
              <Container header={<Header variant="h2">Key deletion</Header>}>
                <Checkbox checked={f.allowAdminsDelete} onChange={({ detail }) => set({ allowAdminsDelete: detail.checked }, false)}>
                  Allow key administrators to delete this key.
                </Checkbox>
              </Container>
            </SpaceBetween>
          ),
        },
        {
          title: "Define key usage permissions",
          isOptional: true,
          errorText: stepError(2),
          content: (
            <SpaceBetween size="l">
              <PrincipalTable title="Key users" description="IAM users and roles that can use the replica keys." selected={f.users} onChange={(users) => set({ users }, false)} />
              <Container header={<Header variant="h2">Other AWS accounts</Header>}>
                <AccountsEditor accounts={f.accounts} onChange={(accounts) => set({ accounts }, false)} />
              </Container>
            </SpaceBetween>
          ),
        },
        {
          title: "Review",
          errorText: stepError(3),
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Replica keys</Header>}>
                <ColumnLayout columns={2} variant="text-grid">
                  <Field label="Regions">{f.regions.map((r) => `${regionName(r)} (${r})`).join(", ") || "-"}</Field>
                  <Field label="Alias">{f.alias}</Field>
                  <Field label="Description">{f.description || "-"}</Field>
                  <Field label="Tags">{f.tags.length ? f.tags.map((t) => `${t.key}${t.value ? ` = ${t.value}` : ""}`).join(", ") : "-"}</Field>
                </ColumnLayout>
              </Container>
              <Container
                header={
                  <Header variant="h2" actions={f.policy === null ? <Button onClick={() => set({ policy })}>Edit</Button> : perms && <Button onClick={() => set({ policy: null })}>Discard changes</Button>}>
                    Key policy
                  </Header>
                }
              >
                {f.policy === null ? <CodeBlock label="Key policy" code={policy} /> : <CodeEditor ariaLabel="Key policy" value={f.policy} onChange={(p) => set({ policy: p })} rows={24} />}
              </Container>
              <Box variant="small">Replica keys are created in the Creating state, and become usable within moments.</Box>
              <ActionErrorAlert error={failure} />
            </SpaceBetween>
          ),
        },
      ]}
    />
  );
}
