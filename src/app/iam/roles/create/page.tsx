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
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Textarea from "@cloudscape-design/components/textarea";
import Tiles from "@cloudscape-design/components/tiles";
import CodeEditor from "@/components/CodeEditor";
import { PolicyPicker, type PolicyRow } from "@/components/iam";
import { invalidate } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { iamNameError, policyDocumentError, TRUSTED_SERVICES } from "@/lib/iam";

const CUSTOM_TRUST = JSON.stringify(
  {
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Principal: { AWS: "arn:aws:iam::000000000000:root" },
        Action: "sts:AssumeRole",
      },
    ],
  },
  null,
  2,
);

export default function CreateRolePage() {
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "Roles", href: "/iam/roles" },
    { text: "Create role", href: "/iam/roles/create" },
  ]);
  const router = useRouter();
  const run = useAction();
  const [entity, setEntity] = useState("service");
  const [service, setService] = useState(TRUSTED_SERVICES[0].value);
  const [trust, setTrust] = useState(CUSTOM_TRUST);
  const [policies, setPolicies] = useState<PolicyRow[]>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  const errors = {
    name: iamNameError(name),
    trust: entity === "custom" ? policyDocumentError(trust) : null,
    description: description.length > 1000 ? "At most 1000 characters." : null,
  };

  async function create() {
    setTouched(true);
    if (Object.values(errors).some(Boolean)) return;
    setBusy(true);
    const done = await run(
      () =>
        api("/api/iam/roles", {
          method: "POST",
          body: JSON.stringify({
            name,
            description,
            ...(entity === "service" ? { service } : { trustPolicy: JSON.parse(trust) }),
            policyArns: policies.map((p) => p.arn),
          }),
        }),
      `Created role "${name}".`,
      { successPath: `/iam/roles/details/${name}` },
    );
    setBusy(false);
    if (done.ok) {
      await invalidate("/api/iam/roles");
      router.push(`/iam/roles/details/${name}`);
    }
  }

  return (
    <ContentLayout header={<Header variant="h1">Create role</Header>}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button formAction="none" variant="link" onClick={() => router.push("/iam/roles")}>
                Cancel
              </Button>
              <Button variant="primary" loading={busy}>
                Create role
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container
              header={
                <Header variant="h2" description="Who may assume this role. This becomes the role's trust policy.">
                  Trusted entity
                </Header>
              }
            >
              <SpaceBetween size="l">
                <Tiles
                  value={entity}
                  onChange={({ detail }) => setEntity(detail.value)}
                  columns={2}
                  items={[
                    {
                      value: "service",
                      label: "AWS service",
                      description: "Let a service like Lambda or EC2 act with this role's permissions.",
                    },
                    {
                      value: "custom",
                      label: "Custom trust policy",
                      description: "Write the trust policy yourself.",
                    },
                  ]}
                />
                {entity === "service" ? (
                  <FormField label="Service">
                    <Select
                      selectedOption={TRUSTED_SERVICES.find((s) => s.value === service) ?? null}
                      onChange={({ detail }) => setService(detail.selectedOption.value!)}
                      options={TRUSTED_SERVICES.map((s) => ({ ...s, description: s.value }))}
                    />
                  </FormField>
                ) : (
                  <FormField label="Trust policy" errorText={touched ? errors.trust : undefined}>
                    <CodeEditor ariaLabel="Trust policy JSON" value={trust} onChange={setTrust} rows={14} />
                  </FormField>
                )}
              </SpaceBetween>
            </Container>
            <Container
              header={
                <Header variant="h2" description="Optional. What the role is allowed to do.">
                  Add permissions
                </Header>
              }
            >
              <PolicyPicker selected={policies} onChange={setPolicies} />
            </Container>
            <Container header={<Header variant="h2">Role details</Header>}>
              <SpaceBetween size="l">
                <FormField
                  label="Role name"
                  constraintText="Up to 64 characters: letters, numbers and + = , . @ _ -"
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
