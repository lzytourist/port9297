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
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { functionNameError, RUNTIMES, type RuntimeId } from "@/lib/lambda";

interface Role {
  name: string;
  arn: string;
  trustedServices: string[];
}

export default function CreateFunctionPage() {
  useBreadcrumbs([
    { text: "Lambda", href: "/lambda" },
    { text: "Functions", href: "/lambda" },
    { text: "Create function", href: "/lambda/create" },
  ]);
  const router = useRouter();
  const run = useAction();
  const [name, setName] = useState("");
  const [touched, setTouched] = useState(false);
  const [runtime, setRuntime] = useState<RuntimeId>("nodejs22.x");
  const [architecture, setArchitecture] = useState("x86_64");
  const [roleMode, setRoleMode] = useState<"new" | "existing">("new");
  const [roleArn, setRoleArn] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const { data: rolesData, isLoading: rolesLoading } = useApi<{ roles: Role[] }>(
    roleMode === "existing" ? "/api/iam/roles" : null,
  );
  const lambdaRoles = (rolesData?.roles ?? []).filter((r) => r.trustedServices.includes("lambda.amazonaws.com"));

  const nameError = functionNameError(name);
  const roleMissing = roleMode === "existing" && !roleArn;

  async function create() {
    setTouched(true);
    if (nameError || roleMissing) return;
    setCreating(true);
    const created = await run(
      () =>
        api("/api/lambda/functions", {
          method: "POST",
          body: JSON.stringify({ name, runtime, architecture, roleArn: roleMode === "existing" ? roleArn : undefined }),
        }),
      `Created function "${name}". Use the Test tab to run it.`,
      { successPath: `/lambda/functions/${name}` },
    );
    setCreating(false);
    if (created.ok) {
      await invalidate("/api/lambda/functions");
      router.push(`/lambda/functions/${name}`);
    }
  }

  return (
    <ContentLayout
      header={
        <Header variant="h1" description="Start with a simple example function you can edit and test.">
          Create function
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
              <Button formAction="none" variant="link" onClick={() => router.push("/lambda")}>
                Cancel
              </Button>
              <Button variant="primary" loading={creating}>
                Create function
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Basic information</Header>}>
              <SpaceBetween size="l">
                <FormField
                  label="Function name"
                  description="Enter a name that describes the purpose of your function."
                  constraintText="Up to 64 characters: letters, numbers, hyphens and underscores."
                  errorText={touched && name ? nameError : undefined}
                >
                  <Input
                    value={name}
                    placeholder="myFunctionName"
                    autoFocus
                    onChange={({ detail }) => setName(detail.value)}
                    onBlur={() => setTouched(true)}
                  />
                </FormField>
                <FormField
                  label="Runtime"
                  description="The language your function is written in. AWS Emulator runs Node.js and Python."
                >
                  <Select
                    selectedOption={{ value: runtime, label: RUNTIMES.find((r) => r.id === runtime)?.label }}
                    onChange={({ detail }) => setRuntime(detail.selectedOption.value as RuntimeId)}
                    options={[
                      { label: "Node.js", options: RUNTIMES.filter((r) => r.id.startsWith("node")).map((r) => ({ value: r.id, label: r.label })) },
                      { label: "Python", options: RUNTIMES.filter((r) => r.id.startsWith("python")).map((r) => ({ value: r.id, label: r.label })) },
                    ]}
                  />
                </FormField>
                <FormField label="Architecture" description="The instruction set your function runs on.">
                  <Tiles
                    value={architecture}
                    onChange={({ detail }) => setArchitecture(detail.value)}
                    items={[
                      { value: "x86_64", label: "x86_64" },
                      { value: "arm64", label: "arm64" },
                    ]}
                  />
                </FormField>
              </SpaceBetween>
            </Container>
            <Container
              header={
                <Header
                  variant="h2"
                  description="The execution role gives your function permission to use other services."
                >
                  Permissions
                </Header>
              }
            >
              <SpaceBetween size="l">
                <RadioGroup
                  value={roleMode}
                  onChange={({ detail }) => setRoleMode(detail.value as "new" | "existing")}
                  items={[
                    {
                      value: "new",
                      label: "Create a new role with basic Lambda permissions",
                      description: "Creates a role that allows writing logs (AWSLambdaBasicExecutionRole).",
                    },
                    { value: "existing", label: "Use an existing role" },
                  ]}
                />
                {roleMode === "existing" && (
                  <FormField
                    label="Existing role"
                    description="Roles whose trust policy allows Lambda to use them."
                    errorText={touched && roleMissing ? "Choose a role." : undefined}
                  >
                    <Select
                      statusType={rolesLoading ? "loading" : "finished"}
                      loadingText="Loading roles"
                      empty="No roles trust lambda.amazonaws.com yet."
                      placeholder="Choose a role"
                      selectedOption={roleArn ? { value: roleArn, label: roleArn.split("/").pop() } : null}
                      onChange={({ detail }) => setRoleArn(detail.selectedOption.value ?? null)}
                      options={lambdaRoles.map((r) => ({ value: r.arn, label: r.name, description: r.arn }))}
                    />
                  </FormField>
                )}
              </SpaceBetween>
            </Container>
          </SpaceBetween>
        </Form>
      </form>
    </ContentLayout>
  );
}
