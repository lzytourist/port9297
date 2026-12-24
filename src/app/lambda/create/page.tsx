"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Tiles from "@cloudscape-design/components/tiles";
import { invalidate } from "@/components/InstanceProvider";
import { CorsFields, NO_CORS, RolePicker } from "@/components/lambda";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { functionHref, functionNameError, lambdaTagsError, RUNTIMES, type Cors, type RuntimeId, type TagPair } from "@/lib/lambda";

export default function CreateFunctionPage() {
  useBreadcrumbs([
    { text: "Lambda", href: "/lambda" },
    { text: "Functions", href: "/lambda" },
    { text: "Create function", href: "/lambda/create" },
  ]);
  const router = useRouter();
  const run = useAction();
  const [name, setName] = useState("");
  const [runtime, setRuntime] = useState<RuntimeId>("nodejs24.x");
  const [architecture, setArchitecture] = useState<"x86_64" | "arm64">("x86_64");
  const [roleMode, setRoleMode] = useState<"new" | "existing">("new");
  const [roleArn, setRoleArn] = useState<string | null>(null);
  const [urlEnabled, setUrlEnabled] = useState(false);
  const [authType, setAuthType] = useState<"AWS_IAM" | "NONE">("AWS_IAM");
  const [invokeMode, setInvokeMode] = useState<"BUFFERED" | "RESPONSE_STREAM">("BUFFERED");
  const [corsEnabled, setCorsEnabled] = useState(false);
  const [cors, setCors] = useState<Cors>(NO_CORS);
  const [tagsEnabled, setTagsEnabled] = useState(false);
  const [tags, setTags] = useState<TagPair[]>([]);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  const nameError = functionNameError(name);
  const problem =
    nameError ?? (roleMode === "existing" && !roleArn ? "Choose an existing role." : null) ?? (tagsEnabled ? lambdaTagsError(tags) : null);

  async function create() {
    setTouched(true);
    if (problem) return;
    setBusy(true);
    const done = await run(
      () =>
        api("/api/lambda/functions", {
          method: "POST",
          body: JSON.stringify({
            name,
            runtime,
            architecture,
            roleArn: roleMode === "existing" ? roleArn : null,
            url: urlEnabled ? { authType, invokeMode, cors: corsEnabled ? cors : null } : null,
            tags: tagsEnabled ? tags : [],
          }),
        }),
      `Successfully created the function ${name}. You can now change its code and configuration. To invoke your function with a test event, choose "Test".`,
      { successPath: `/lambda/functions/${name}`, inlineError: true },
    );
    setBusy(false);
    if (done.ok) {
      await invalidate("/api/lambda/functions");
      router.push(functionHref(name));
    } else setError(done.error);
  }

  return (
    <ContentLayout header={<Header variant="h1">Create function</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push("/lambda")}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={create}>
              Create function
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container>
            <Tiles
              value="scratch"
              columns={3}
              items={[
                { value: "scratch", label: "Author from scratch", description: "Start with a simple Hello World example." },
                { value: "blueprint", label: "Use a blueprint", description: "Not available in AWS Emulator.", disabled: true },
                { value: "image", label: "Container image", description: "Not available in AWS Emulator.", disabled: true },
              ]}
            />
          </Container>
          <Container header={<Header variant="h2">Basic information</Header>}>
            <SpaceBetween size="l">
              <FormField
                label="Function name"
                description="Enter a name that describes the purpose of your function."
                constraintText="Function name must be 1 to 64 characters, must be unique to the Region, and can't include spaces. Valid characters are a-z, A-Z, 0-9, hyphens (-), and underscores (_)."
                errorText={touched ? nameError : undefined}
              >
                <Input value={name} placeholder="myFunctionName" autoFocus onChange={({ detail }) => setName(detail.value)} />
              </FormField>
              <FormField label="Runtime" description="Choose the language to use to write your function. AWS Emulator runs Node.js and Python functions.">
                <Select
                  selectedOption={{ value: runtime, label: RUNTIMES.find((r) => r.id === runtime)!.label }}
                  options={RUNTIMES.map((r) => ({ value: r.id, label: r.label }))}
                  onChange={({ detail }) => setRuntime(detail.selectedOption.value as RuntimeId)}
                />
              </FormField>
              <FormField label="Architecture" description="Choose the instruction set architecture you want for your function code.">
                <RadioGroup
                  value={architecture}
                  onChange={({ detail }) => setArchitecture(detail.value as "x86_64" | "arm64")}
                  items={[
                    { value: "arm64", label: "arm64" },
                    { value: "x86_64", label: "x86_64" },
                  ]}
                />
              </FormField>
            </SpaceBetween>
          </Container>
          <Container
            header={
              <Header variant="h2" description="By default, Lambda will create an execution role with permissions to upload logs to Amazon CloudWatch Logs. You can customize this default role later when adding triggers.">
                Permissions
              </Header>
            }
          >
            <ExpandableSection headerText="Change default execution role">
              <SpaceBetween size="m">
                <FormField label="Execution role" description="Choose a role that defines the permissions of your function.">
                  <RadioGroup
                    value={roleMode}
                    onChange={({ detail }) => setRoleMode(detail.value as "new" | "existing")}
                    items={[
                      { value: "new", label: "Create a new role with basic Lambda permissions" },
                      { value: "existing", label: "Use an existing role" },
                    ]}
                  />
                </FormField>
                {roleMode === "new" ? (
                  <Alert type="info">
                    Role creation might take a few minutes. Please do not delete the role or edit the trust or permissions
                    policies in this role. Lambda will create an execution role named {name || "<function-name>"}-role-xxxxxxxx,
                    with permission to upload logs to Amazon CloudWatch Logs.
                  </Alert>
                ) : (
                  <RolePicker value={roleArn} onChange={setRoleArn} invalid={touched && !roleArn} />
                )}
              </SpaceBetween>
            </ExpandableSection>
          </Container>
          <Container>
            <ExpandableSection headerText="Additional configurations" headerDescription="Use additional configurations to set up networking, security, and governance for your function. These settings help secure and customize your Lambda function deployment.">
              <SpaceBetween size="l">
                <SpaceBetween size="s">
                  <Checkbox checked={urlEnabled} onChange={({ detail }) => setUrlEnabled(detail.checked)} description="Use function URLs to assign HTTP(S) endpoints to your Lambda function.">
                    Function URL
                  </Checkbox>
                  {urlEnabled && (
                    <SpaceBetween size="m">
                      <FormField label="Auth type" description="Choose the auth type for your function URL.">
                        <RadioGroup
                          value={authType}
                          onChange={({ detail }) => setAuthType(detail.value as "AWS_IAM" | "NONE")}
                          items={[
                            { value: "AWS_IAM", label: "AWS_IAM", description: "Only authenticated IAM users and roles can make requests to your function URL." },
                            { value: "NONE", label: "NONE", description: "Lambda won't perform IAM authentication on requests to your function URL. The URL endpoint will be public unless you implement your own authorization logic in your function." },
                          ]}
                        />
                      </FormField>
                      <FormField label="Invoke mode">
                        <RadioGroup
                          value={invokeMode}
                          onChange={({ detail }) => setInvokeMode(detail.value as "BUFFERED" | "RESPONSE_STREAM")}
                          items={[
                            { value: "BUFFERED", label: "BUFFERED (default)", description: "Lambda invokes your function using the Invoke API. Invocation results are available when the payload is complete." },
                            { value: "RESPONSE_STREAM", label: "RESPONSE_STREAM", description: "Your function streams payload results as they become available." },
                          ]}
                        />
                      </FormField>
                      <Checkbox checked={corsEnabled} onChange={({ detail }) => setCorsEnabled(detail.checked)} description="Use CORS to allow access to your function URL from any domain.">
                        Configure cross-origin resource sharing (CORS)
                      </Checkbox>
                      {corsEnabled && <CorsFields cors={cors} onChange={setCors} />}
                    </SpaceBetween>
                  )}
                </SpaceBetween>
                <SpaceBetween size="s">
                  <Checkbox checked={tagsEnabled} onChange={({ detail }) => setTagsEnabled(detail.checked)} description="A tag is a label that you assign to an AWS resource.">
                    Tags
                  </Checkbox>
                  {tagsEnabled && <S3TagsEditor tags={tags} onChange={setTags} max={50} />}
                </SpaceBetween>
              </SpaceBetween>
            </ExpandableSection>
          </Container>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
