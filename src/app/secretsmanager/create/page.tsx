"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Textarea from "@cloudscape-design/components/textarea";
import Tiles from "@cloudscape-design/components/tiles";
import Wizard from "@cloudscape-design/components/wizard";
import CodeBlock from "@/components/CodeBlock";
import CodeEditor from "@/components/CodeEditor";
import { WIZARD_STRINGS } from "@/components/iam";
import { useInstance } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor, Field } from "@/components/s3";
import { KmsKeySelect, refreshSecrets, ReplicaEditor, RotationFields, secretCrumbs, ValueEditor } from "@/components/secrets";
import { api } from "@/lib/api";
import { regionName } from "@/lib/regions";
import { createStepError, defaultCreateSecretForm, ENGINES, rotationSchedule, secretHref, type CreateSecretForm, type DatabaseForm } from "@/lib/secrets";

const SAMPLE_POLICY = JSON.stringify(
  {
    Version: "2012-10-17",
    Statement: [{ Effect: "Allow", Principal: { AWS: "arn:aws:iam::000000000000:role/my-app" }, Action: "secretsmanager:GetSecretValue", Resource: "*" }],
  },
  null,
  2,
);

function DatabaseFields({ d, set }: { d: DatabaseForm; set: (d: DatabaseForm) => void }) {
  return (
    <SpaceBetween size="l">
      <ColumnLayout columns={2}>
        <FormField label="User name">
          <Input value={d.username} onChange={({ detail }) => set({ ...d, username: detail.value })} />
        </FormField>
        <FormField label="Password">
          <Input type="password" value={d.password} onChange={({ detail }) => set({ ...d, password: detail.value })} />
        </FormField>
      </ColumnLayout>
      <FormField label="Database">
        <Select
          selectedOption={ENGINES.map((e) => ({ value: e.value, label: e.label })).find((o) => o.value === d.engine)!}
          options={ENGINES.map((e) => ({ value: e.value, label: e.label }))}
          onChange={({ detail }) => set({ ...d, engine: detail.selectedOption.value as DatabaseForm["engine"], port: ENGINES.find((e) => e.value === detail.selectedOption.value)!.port })}
        />
      </FormField>
      <ColumnLayout columns={3}>
        <FormField label="Server address">
          <Input value={d.host} placeholder="db.example.com" onChange={({ detail }) => set({ ...d, host: detail.value })} />
        </FormField>
        <FormField label="Database name - optional">
          <Input value={d.dbname} onChange={({ detail }) => set({ ...d, dbname: detail.value })} />
        </FormField>
        <FormField label="Port">
          <Input type="number" value={d.port} onChange={({ detail }) => set({ ...d, port: detail.value })} />
        </FormField>
      </ColumnLayout>
    </SpaceBetween>
  );
}

export default function StoreSecretPage() {
  useBreadcrumbs(secretCrumbs(undefined, { text: "Store a new secret", href: "/secretsmanager/create" }));
  const router = useRouter();
  const run = useAction();
  const { region } = useInstance();
  const [f, setF] = useState<CreateSecretForm>(defaultCreateSecretForm);
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const stepError = (i: number) => (touched.includes(i) ? (createStepError(f, i, region) ?? undefined) : undefined);
  const go = (to: number) => {
    for (let i = 0; i < to; i++) {
      if (createStepError(f, i, region)) {
        setTouched([...touched, i]);
        setStep(i);
        return;
      }
    }
    setStep(to);
  };
  const store = async () => {
    setBusy(true);
    const done = await run(() => api("/api/secrets", { method: "POST", body: JSON.stringify({ form: f }) }), `You successfully stored the secret ${f.name}.`, { successPath: secretHref(f.name), inlineError: true });
    setBusy(false);
    if (done.ok) {
      await refreshSecrets();
      router.push(secretHref(f.name));
    } else setError(done.error);
  };
  return (
    <Wizard
      i18nStrings={{ ...WIZARD_STRINGS, submitButton: "Store" }}
      activeStepIndex={step}
      isLoadingNextStep={busy}
      onCancel={() => router.push("/secretsmanager")}
      onNavigate={({ detail }) => go(detail.requestedStepIndex)}
      onSubmit={store}
      steps={[
        {
          title: "Choose secret type",
          errorText: stepError(0),
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Secret type</Header>}>
                <Tiles
                  value={f.type}
                  columns={2}
                  onChange={({ detail }) => setF({ ...f, type: detail.value as CreateSecretForm["type"] })}
                  items={[
                    { value: "database", label: "Credentials for other database", description: "A user name, password and connection details for a database." },
                    { value: "other", label: "Other type of secret", description: "API keys, OAuth tokens and other secrets, as key/value pairs or plaintext." },
                  ]}
                />
              </Container>
              <Container header={<Header variant="h2" description={f.type === "database" ? "Stored as JSON in the structure the rotation templates expect." : "Up to 65,536 bytes."}>{f.type === "database" ? "Credentials" : "Key/value pairs"}</Header>}>
                {f.type === "database" ? <DatabaseFields d={f.database} set={(database) => setF({ ...f, database })} /> : <ValueEditor value={f.value} set={(v) => setF({ ...f, value: v })} />}
              </Container>
              <Container header={<Header variant="h2">Encryption key</Header>}>
                <KmsKeySelect value={f.kmsKeyId} onChange={(kmsKeyId) => setF({ ...f, kmsKeyId })} />
              </Container>
            </SpaceBetween>
          ),
        },
        {
          title: "Configure secret",
          errorText: stepError(1),
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Secret name and description</Header>}>
                <SpaceBetween size="l">
                  <FormField label="Secret name" description="A descriptive name that helps you find your secret later, such as prod/app/db." constraintText="1-512 letters, numbers and /_+=.@- characters.">
                    <Input value={f.name} placeholder="prod/AppBeta/MySql" onChange={({ detail }) => setF({ ...f, name: detail.value })} />
                  </FormField>
                  <FormField label="Description - optional" constraintText="Up to 2,048 characters.">
                    <Textarea value={f.description} rows={2} placeholder="Access to MySQL prod database for my AppBeta" onChange={({ detail }) => setF({ ...f, description: detail.value })} />
                  </FormField>
                </SpaceBetween>
              </Container>
              <ExpandableSection variant="container" headerText="Tags - optional" defaultExpanded={f.tags.length > 0}>
                <S3TagsEditor tags={f.tags} onChange={(tags) => setF({ ...f, tags })} max={50} />
              </ExpandableSection>
              <ExpandableSection variant="container" headerText="Resource permissions - optional" headerDescription="A resource policy that lets other principals, such as roles in other accounts, access the secret." defaultExpanded={!!f.policy}>
                <SpaceBetween size="s">
                  <CodeEditor ariaLabel="Resource permissions" value={f.policy} onChange={(policy) => setF({ ...f, policy })} rows={12} />
                  <Box variant="small">Leave empty for no resource policy. Policies that make the secret public are refused.</Box>
                  {!f.policy && (
                    <Box>
                      <a
                        href="#"
                        onClick={(e) => {
                          e.preventDefault();
                          setF({ ...f, policy: SAMPLE_POLICY });
                        }}
                      >
                        Start from a sample policy
                      </a>
                    </Box>
                  )}
                </SpaceBetween>
              </ExpandableSection>
              <ExpandableSection variant="container" headerText="Replicate secret - optional" headerDescription="Keep read-only copies of the secret in other Regions." defaultExpanded={f.replicas.length > 0}>
                <ReplicaEditor replicas={f.replicas} set={(replicas) => setF({ ...f, replicas })} />
              </ExpandableSection>
            </SpaceBetween>
          ),
        },
        {
          title: "Configure rotation",
          isOptional: true,
          errorText: stepError(2),
          content: (
            <Container header={<Header variant="h2" description="Rotation replaces the secret value on a schedule, using a Lambda function.">Configure automatic rotation</Header>}>
              <RotationFields r={f.rotation} set={(rotation) => setF({ ...f, rotation })} />
            </Container>
          ),
        },
        {
          title: "Review",
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Secret type and encryption</Header>}>
                <ColumnLayout columns={2} variant="text-grid">
                  <Field label="Secret type">{f.type === "database" ? "Credentials for other database" : "Other type of secret"}</Field>
                  <Field label="Encryption key">{f.kmsKeyId === "alias/aws/secretsmanager" ? "aws/secretsmanager" : f.kmsKeyId}</Field>
                </ColumnLayout>
              </Container>
              <Container header={<Header variant="h2">Secret configuration</Header>}>
                <ColumnLayout columns={2} variant="text-grid">
                  <Field label="Secret name">{f.name}</Field>
                  <Field label="Secret description">{f.description || "-"}</Field>
                  <Field label="Tags">{f.tags.length ? f.tags.map((t) => `${t.key}${t.value ? `=${t.value}` : ""}`).join(", ") : "-"}</Field>
                  <Field label="Resource permissions">{f.policy.trim() ? "Resource policy attached" : "-"}</Field>
                  <Field label="Replication">{f.replicas.length ? f.replicas.map((r) => regionName(r.region)).join(", ") : "-"}</Field>
                </ColumnLayout>
              </Container>
              <Container header={<Header variant="h2">Rotation configuration</Header>}>
                <ColumnLayout columns={2} variant="text-grid">
                  <Field label="Automatic rotation">{f.rotation.enabled ? "Enabled" : "Disabled"}</Field>
                  {f.rotation.enabled && <Field label="Rotation schedule">{rotationSchedule(f.rotation)}</Field>}
                  {f.rotation.enabled && <Field label="Rotation function">{f.rotation.functionArn.split(":").pop()}</Field>}
                </ColumnLayout>
              </Container>
              <ExpandableSection variant="container" headerText="Sample code" headerDescription="Retrieve the secret in your application." defaultExpanded>
                <SpaceBetween size="m">
                  <CodeBlock
                    label="JavaScript"
                    code={`import { SecretsManagerClient, GetSecretValueCommand } from "@aws-sdk/client-secrets-manager";\n\nconst client = new SecretsManagerClient({ region: "${region}" });\nconst response = await client.send(new GetSecretValueCommand({ SecretId: "${f.name}" }));\nconst secret = ${f.type === "database" || f.value.mode === "kv" ? "JSON.parse(response.SecretString)" : "response.SecretString"};`}
                  />
                  <CodeBlock label="Python" code={`import boto3\n\nclient = boto3.client("secretsmanager", region_name="${region}")\nsecret = client.get_secret_value(SecretId="${f.name}")["SecretString"]`} />
                </SpaceBetween>
              </ExpandableSection>
              {f.rotation.enabled && f.rotation.rotateImmediately && <Alert type="info">The rotation function runs right after the secret is stored, so the value you entered is replaced.</Alert>}
              <ActionErrorAlert error={error} />
            </SpaceBetween>
          ),
        },
      ]}
    />
  );
}
